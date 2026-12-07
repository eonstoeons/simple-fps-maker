#!/usr/bin/env python3
"""Built-in texture set for Simple FPS Maker.

Procedurally paints 120 original 64x64 pixel-art textures (walls, doors, floors,
ceilings, trim) for a gritty 1990s-style 2.5D shooter, using only numpy and
Pillow. Every texture tiles seamlessly in both directions: all noise lives on a
64x64 torus and every drawing helper wraps around the edges. Textures are grouped
into theme packs (industrial, military, scifi, horror, urban, nature, classic)
that the library can show together; see PACKS and META near the end.

Outputs (paths relative to the project root):
  src/assets/builtin/textures/<id>.png     one 64x64 RGB PNG per texture
  src/assets/builtin/textures/textures.json  id / name / category / mean colour /
                                             packs / search tags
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


# ===========================================================================
# Theme packs (textures 69+): industrial, military, sci-fi and horror sets
# whose walls, doors, floors, ceilings and steps belong together. As above,
# this only adds palettes, helpers and textures, so earlier PNGs stay
# byte-identical.
# ===========================================================================

PAL.update({
    # industrial
    "ind_grey":     ramp("3a3b38 565853 74766f 8f918a a5a69e b4b5ac", 8),
    "ind_blue":     ramp("17212b 23303f 314358 41566e 536a83 677e95", 8),
    "iron":         ramp("1a1816 2a2724 3b3632 4d4741 5f5850 716961 807870", 9),
    "furnace":      ramp("4a1206 7a2208 aa3c0a d4600e f08c1c fcbc44 ffe490", 9),
    "furnace_lit":  ramp("2c1c14 4a2c1c 6a3e24 88502e a0623a", 6),
    "insul":        ramp("3c403a 585d55 767b71 92968a a7aa9d b6b9ab", 8),
    "elec_grey":    ramp("2e3132 4a4e50 686c6e 85898a 9ea1a1 b0b2b1", 8),
    "breaker":      ramp("4c4a44 6e6b62 908c80 aaa698 bcb8aa", 6),
    "oil":          ramp("0f0f0e 181816 22211e 2d2b27 393631 47443e", 6),
    "oxide":        ramp("24120c 3a1c13 52261b 6a3123 7c3c2b 8c4a37", 8),
})

DOME_HEAD = {(0, 0): 0.70, (1, 0): 0.88, (2, 0): 0.62, (0, 1): 0.86, (1, 1): 0.74, (2, 1): 0.46,
             (0, 2): 0.56, (1, 2): 0.44, (2, 2): 0.30}
DOME_SHADOW = {(3, 1): -0.14, (3, 2): -0.22, (3, 3): -0.22, (1, 3): -0.16, (2, 3): -0.22, (0, 3): -0.06}


def scuffs(c, r, n, y0, y1, amount=0.2, lmin=2, lmax=7):
    """Short horizontal kick and scrape marks between rows y0 and y1."""
    for _ in range(n):
        x, y = int(r.integers(0, S)), int(r.integers(y0, y1))
        c.shade[y % S, np.arange(x, x + int(r.integers(lmin, lmax))) % S] -= amount


def scratches(c, r, n, amount=0.12, lmin=3, lmax=9, mask=None):
    """Bright scratches in random directions (only inside `mask`)."""
    for _ in range(n):
        x0, y0 = r.integers(0, S, 2)
        a, L = r.uniform(0, math.pi), r.integers(lmin, lmax)
        ys, xs = line_pts(x0, y0, x0 + math.cos(a) * L, y0 + math.sin(a) * L)
        ok = np.ones(len(xs), bool) if mask is None else mask[ys, xs]
        c.shade[ys[ok], xs[ok]] += amount


def rain_streaks(r, n, seed, ys=None, lmin=8, lmax=26, wmax=3, smin=0.4, smax=0.8):
    """Soft vertical grime streak field (0..1) like the starter walls use."""
    st = np.zeros((S, S))
    for _ in range(n):
        y0 = r.integers(0, S) if ys is None else int(r.choice(ys))
        streak(st, r, r.integers(0, S), y0, r.integers(lmin, lmax), width=int(r.integers(1, wmax + 1)),
               strength=r.uniform(smin, smax), wander=0.1)
    return st * (0.5 + 0.5 * fbm(8, 2, seed, aspect=(2, 0.25)))


def chip_paint(c, paint_mask, seed, level, bias=None, under="steel", rusty=True):
    """Knock chips out of a painted area down to bare metal (and rust in the big ones)."""
    w = fbm(6, 4, seed) + (white(seed + 1) - 0.5) * 0.14
    if bias is not None:
        w = w + bias
    chips = keep_big(erode(dilate(w > level)), 1) & paint_mask
    c.paint(chips, under)
    c.shade[chips] = (0.5 + (white(seed + 2) - 0.5) * 0.14)[chips]
    if rusty:
        core = erode(chips) & (fbm(8, 2, seed + 3) > 0.42)
        c.paint(core, "rust")
        c.shade[core] = (0.42 + (white(seed + 4) - 0.5) * 0.3)[core]
    c.shade += emboss(~chips, hi=0.1, lo=0.0, cast=0.16) * dilate(chips)
    return chips


# ---------------------------------------------------------------------------
# Industrial pack
# ---------------------------------------------------------------------------

def wall_steel_painted():
    """Two-tone painted steel sheeting, pale grey over a dark blue dado, worn to bare metal."""
    r = rng(9010)
    c = Canvas("ind_grey")
    lower = YY >= 44
    c.paint(lower, "ind_blue")
    c.shade = 0.6 + (fbm(4, 4, 90101) - 0.5) * 0.14 + (fbm(16, 2, 90102) - 0.5) * 0.05
    c.shade[lower] -= 0.06
    # standing seams every 32 px
    sx = XX % 32
    rib = sx < 3
    c.shade[rib] = (np.array([0.88, 0.72, 0.44])[np.clip(sx, 0, 2)] + (fbm(8, 2, 90103) - 0.5) * 0.08)[rib]
    c.shade[sx == 3] -= 0.22
    c.shade[sx == 4] -= 0.08
    # the upper sheet laps over the lower one
    c.shade[42, :] += 0.1
    c.shade[43, :] = 0.1
    c.shade[44, :] -= 0.2
    c.shade[45, :] -= 0.07
    st = np.zeros((S, S))
    for x in range(8, S, 8):
        if x % 32 == 0:
            continue
        stamp(c.shade, x - 1, 39, SCREW_HEAD, SCREW_SHADOW)
        if r.random() < 0.5:
            streak(st, r, x - 1, 41, r.integers(6, 16), strength=0.9, wander=0.05)
    bias = np.where((sx == 2) | (np.abs(YY - 43.5) < 2), 0.08, 0.0) + np.where(YY > 56, 0.1, 0.0)
    bare = chip_paint(c, np.ones((S, S), bool), 90104, 0.8, bias)
    st += rain_streaks(r, 5, 90109, lmin=10, lmax=24, wmax=2)
    c.paint((st + (BAYER - 0.5) * 0.3 > 0.55) & ~bare, "rust_stain")
    c.shade -= st * 0.15 + np.clip(fbm(3, 4, 90110) - 0.55, 0, 1) * 0.4
    scuffs(c, r, 10, 50, 62, 0.2)
    scratches(c, r, 8, 0.1, mask=~bare)
    return c.render(dither=0.5, grain=0.25, seed=90111)


def wall_riveted():
    """Heavy lapped iron plates held by rows of dome rivets, weeping rust."""
    r = rng(9020)
    c = Canvas("iron")
    row, ly = YY // 32, YY % 32
    tone = r.normal(0, 0.05, 2)
    c.shade = 0.5 + tone[row] + (fbm(4, 4, 90201) - 0.5) * 0.2 + (fbm(12, 3, 90202) - 0.5) * 0.08
    c.shade += (white(90203) - 0.5) * 0.05
    # each plate row laps over the one below: a dark edge, then its shadow
    c.shade[ly == 29] += 0.06
    c.shade[ly == 31] -= 0.3
    c.shade[ly == 0] -= 0.16
    c.shade[ly == 1] -= 0.06
    # butt straps over the vertical joints, staggered row to row
    strap = np.zeros((S, S), bool)
    for k, x0 in ((0, 12), (1, 44)):
        strap |= (row == k) & (((XX - x0) % S) < 9)
    c.shade[strap] += 0.05
    c.shade += emboss(strap, hi=0.18, lo=0.22, cast=0.25, cast_len=2) * ~((ly == 31) | (ly == 0))
    st = np.zeros((S, S))
    rivets = []
    for k in range(2):
        for x in range(1, S, 8):
            rivets += [(x, 32 * k + 25), (x + 4, 32 * k + 3)]
        x0 = (12, 44)[k]
        for y in (10, 18):
            rivets += [(x0 + 1, 32 * k + y), (x0 + 5, 32 * k + y)]
    for x, y in rivets:
        stamp(c.shade, x, y, DOME_HEAD, DOME_SHADOW)
        if r.random() < 0.3:
            streak(st, r, x + 1, y + 3, r.integers(5, 16), width=int(r.integers(1, 3)), strength=0.9, wander=0.05)
    st *= 0.5 + 0.5 * fbm(8, 2, 90204, aspect=(2, 0.25))
    c.paint(st + (BAYER - 0.5) * 0.3 > 0.5, "rust_orange")
    c.shade -= st * 0.08
    bloom = (fbm(5, 4, 90205) + (white(90206) - 0.5) * 0.25) > 0.74
    c.paint(bloom, "rust")
    c.shade[bloom] += 0.04
    c.shade -= np.clip(fbm(3, 4, 90207) - 0.55, 0, 1) * 0.4
    scratches(c, r, 10, 0.1)
    return c.render(dither=0.55, grain=0.3, seed=90208)


def wall_insulated():
    """Factory sandwich panels: shallow flutes, a capped joint, dents and grime."""
    r = rng(9030)
    c = Canvas("insul")
    fy = YY % 8
    c.shade = 0.62 + np.cos(2 * np.pi * (YY + 0.5) / 8) * 0.04 + (fbm(4, 4, 90301) - 0.5) * 0.1
    c.shade += (fbm(16, 2, 90302) - 0.5) * 0.04
    c.shade[fy == 0] += 0.1
    c.shade[fy == 6] -= 0.1
    # aluminium cover strip over the panel joint
    cap = (XX >= 29) & (XX < 35)
    c.paint(cap, "galv")
    c.shade[cap] = (np.array([0.86, 0.72, 0.64, 0.6, 0.52, 0.32])[np.clip(XX - 29, 0, 5)]
                    + (fbm(4, 2, 90303, aspect=(0.5, 4)) - 0.5) * 0.08)[cap]
    c.shade[XX == 35] -= 0.2
    c.shade[XX == 36] -= 0.07
    st = np.zeros((S, S))
    for y in (6, 22, 38, 54):
        stamp(c.shade, 31, y, SCREW_HEAD, SCREW_SHADOW)
        if r.random() < 0.6:
            streak(st, r, 31, y + 2, r.integers(4, 12), strength=0.8, wander=0.0)
    for dx, dy, k in ((14, 46, 1.4), (50, 18, 1.0), (45, 57, 0.8)):
        bump = np.exp(-(wrapd(XX, dx) ** 2 / 14 + wrapd(YY, dy) ** 2 / 9))
        c.shade += relief(-bump, 1.8 * k) * ~cap
    stain = blob_mask(90304, 0.06, cells=4, jag=0.15) & ~cap
    c.shade[stain] -= 0.06
    c.shade[tide_ring(stain)] -= 0.1
    st += rain_streaks(r, 6, 90305, lmin=8, lmax=20, wmax=2)
    c.shade -= st * 0.16 + np.clip(fbm(3, 4, 90306) - 0.5, 0, 1) * 0.4
    scuffs(c, r, 8, 0, S, 0.16)
    return c.render(dither=0.45, grain=0.2, seed=90307)


def wall_pipes_vertical():
    """A bank of vertical pipes on dark concrete: lagged steam line, red and yellow lines, a valve."""
    r = rng(9040)
    c = Canvas("conc_cool")
    c.shade = 0.4 + (fbm(4, 5, 90401) - 0.5) * 0.24 + (fbm(16, 2, 90402) - 0.5) * 0.08
    specks(c, 90403, 0.012, 0.2)
    # strut channel bolted across the wall behind the pipes
    strut = (YY >= 6) & (YY < 12)
    c.paint(strut, "galv")
    c.shade[strut] = np.array([0.8, 0.62, 0.18, 0.18, 0.52, 0.34])[np.clip(YY - 6, 0, 5)][strut]
    c.shade[(YY == 12) | (YY == 13)] -= 0.18
    lag, tl = pipe_v(c, "lagging", 11.5, 8.0)
    c.shade[lag] += ((fbm(8, 2, 90404) - 0.5) * 0.12)[lag]
    seams = lag & ((YY % 32 == 20) | (YY % 32 == 21))
    c.paint(seams, "galv")
    c.shade[seams] = (cyl(tl) * 0.8 + 0.12)[seams]
    red, tr = pipe_v(c, "pipe_red", 29.5, 5.0)
    yel, ty = pipe_v(c, "pipe_yellow", 42.5, 3.0)
    gal, tg = pipe_v(c, "galv", 55.5, 4.0)
    for m, t in ((red, tr), (yel, ty), (gal, tg)):            # clamps where they cross the strut
        cl = m & (YY >= 7) & (YY < 11)
        c.paint(cl, "chrome")
        c.shade[cl] = (cyl(t) * 0.75 + np.where(YY == 7, 0.15, 0.0))[cl]
    # bolted flange on the red line
    ft = (XX + 0.5 - 29.5) / 7.0
    fl = (np.abs(ft) < 1) & (YY >= 40) & (YY < 44)
    c.paint(fl, "pipe_red")
    c.shade[fl] = (cyl(ft) * 0.8 + np.array([0.16, 0.06, 0.0, -0.14])[np.clip(YY - 40, 0, 3)])[fl]
    c.shade[(YY == 44) & (np.abs(ft) < 1.1)] -= 0.2
    for bx in (24, 34):
        c.shade[41, bx] = 0.95
    # flow label with an arrow pointing down
    band = red & (YY >= 49) & (YY < 58)
    c.paint(band, "enamel")
    c.shade[band] = (cyl(tr) * 0.7 + 0.24)[band]
    arrow = Pen().poly([(28, 50), (31, 50), (31, 53), (33, 53), (29.5, 57), (26, 53), (28, 53)]).mask() & band
    c.paint(arrow, "ink_dark")
    c.shade[arrow] = (cyl(tr) * 0.5 + 0.1)[arrow]
    # gate valve with a red hand wheel on the steel line
    body = (np.abs((XX + 0.5 - 55.5) / 5.5) < 1) & (YY >= 29) & (YY < 45)
    c.paint(body, "galv")
    c.shade[body] = (cyl((XX + 0.5 - 55.5) / 5.5) * 0.8 + 0.05)[body]
    c.shade[body & (YY == 29)] += 0.15
    c.shade[(YY == 45) & (np.abs(XX + 0.5 - 55.5) < 6)] -= 0.22
    wx, wy = XX + 0.5 - 55.5, YY + 0.5 - 37
    wd = np.hypot(wx, wy)
    wheel = (np.abs(wd - 5.6) < 0.9) | ((wd < 5.4) & ((np.abs(wx) < 0.7) | (np.abs(wy) < 0.7)))
    c.paint(wheel, "btn_red")
    c.shade[wheel] = (0.58 - (wx + wy) / 16.0)[wheel]
    c.shade += emboss(wheel, hi=0.0, lo=0.0, cast=0.25) * ~wheel * body
    hub = rect(54, 36, 2, 2)
    c.paint(hub, "chrome")
    c.shade[hub] = 0.8
    st = np.zeros((S, S))
    for x0, y0 in ((27, 44), (31, 44), (53, 45), (57, 45)):
        streak(st, r, x0, y0, r.integers(10, 22), width=2, strength=0.9, wander=0.06)
    st *= 0.5 + 0.5 * fbm(8, 2, 90405, aspect=(2, 0.25))
    wall = ~(lag | red | yel | gal | strut)
    c.paint((st + (BAYER - 0.5) * 0.3 > 0.5) & wall, "rust_stain")
    c.shade -= st * 0.16 * wall + np.clip(fbm(3, 4, 90406) - 0.55, 0, 1) * 0.4
    return c.render(dither=0.5, grain=0.28, seed=90407)


def wall_boiler():
    """The front of an old boiler: riveted iron, a furnace door glowing through its grate, a gauge."""
    r = rng(9050)
    c = Canvas("iron")
    c.shade = 0.5 + (fbm(4, 4, 90501) - 0.5) * 0.2 + (fbm(12, 3, 90502) - 0.5) * 0.08 + (white(90503) - 0.5) * 0.05
    seam = (XX == 0) | (YY == 0)
    c.shade += emboss(~seam, hi=0.14, lo=0.16)
    c.shade[seam] = 0.1
    for k in range(10, S - 4, 8):
        stamp(c.shade, k, 2, DOME_HEAD, DOME_SHADOW)
        stamp(c.shade, 2, k, DOME_HEAD, DOME_SHADOW)
    # firelight spilling round the furnace door, and soot rising above it
    dx = np.maximum(np.abs(XX + 0.5 - 32) - 15, 0)
    dy = np.maximum(np.abs(YY + 0.5 - 39) - 12, 0)
    glow = np.exp(-np.hypot(dx, dy) / 5.0)
    c.paint(glow + (BAYER - 0.5) * 0.5 > 0.5, "furnace_lit")
    c.shade += glow * 0.18
    plume = np.clip(1 - np.hypot((XX + 0.5 - 32) / 13, (YY + 0.5 - 22) / 12), 0, 1) * (0.6 + 0.4 * fbm(6, 3, 90504))
    plume *= YY < 28
    c.shade -= plume * 0.5
    c.paint((plume > 0.55) & (glow < 0.3), "soot")
    # the door: heavy frame, hinges, a grate of glowing slots and a latch
    frame = rect(16, 26, 32, 26)
    door = rect(19, 29, 26, 20)
    c.paint(frame, "iron")
    c.shade[frame] = (0.46 + (fbm(8, 2, 90505) - 0.5) * 0.1)[frame]
    c.shade += emboss(frame, hi=0.22, lo=0.26, cast=0.32, cast_len=2) * ~door
    c.shade[door] = (0.56 + (fbm(6, 3, 90506) - 0.5) * 0.12)[door]
    c.shade += emboss(door, hi=0.2, lo=0.24, cast=0.0) * door
    c.shade[dilate(door) & ~door] = 0.08
    heat = np.exp(-((XX + 0.5 - 32) / 10) ** 2) * (0.75 + 0.25 * fbm(8, 2, 90507))
    for y0 in (33, 37, 41, 45):
        slot = (YY >= y0) & (YY < y0 + 2) & (XX >= 22) & (XX < 42)
        c.paint(slot, "furnace")
        c.shade[slot] = (0.45 + heat * 0.5 + np.where(YY == y0, -0.12, 0.05))[slot]
        c.shade[(YY == y0 + 2) & (XX >= 22) & (XX < 42)] += 0.1
    for hy in (31, 44):
        hinge = rect(14, hy, 6, 3)
        c.paint(hinge, "iron")
        c.shade[hinge] = np.array([0.8, 0.55, 0.3])[np.clip(YY - hy, 0, 2)][hinge]
    latch = rect(42, 37, 9, 2)
    c.paint(latch, "chrome")
    c.shade[latch] = np.where(YY == 37, 0.7, 0.4)[latch]
    c.shade[39, 42:51] -= 0.2
    knob = disc(50.5, 38, 1.8)
    c.paint(knob, "chrome")
    c.shade[knob] = (0.75 - (XX + YY - 88) / 6.0)[knob]
    gauge(c, 12, 14, 7, math.radians(300))
    stub = (XX >= 11) & (XX < 13) & (YY >= 1) & (YY < 7)
    c.paint(stub, "copper")
    c.shade[stub] = np.where(XX == 11, 0.75, 0.45)[stub]
    plate = rect(36, 9, 21, 8)
    c.paint(plate, "brass")
    c.shade[plate] = (0.6 + (fbm(8, 2, 90508) - 0.5) * 0.14)[plate]
    c.shade += emboss(plate, hi=0.22, lo=0.24, cast=0.25) * dilate(plate)
    marks = (bars(r, 11, 39, 54, h=1, wmin=2, wmax=5) | bars(r, 13, 39, 50, h=1, wmin=2, wmax=4)) & plate
    c.shade[marks] = 0.28
    for px in (37, 55):
        c.shade[12, px] = 0.95
    c.shade -= np.clip(fbm(3, 4, 90509) - 0.55, 0, 1) * 0.45
    return c.render(dither=0.5, grain=0.3, seed=90510)


def wall_fusebox():
    """Electrical panel: conduits into a grey cabinet of breakers, a red isolator and a shock sign."""
    r = rng(9060)
    c = Canvas("conc_cool")
    plain_concrete(c, r, 90601)
    c.shade -= 0.06
    for xc in (10.5, 17.5, 50.5):
        pipe_v(c, "galv", xc, 2.0)
    cab = rect(4, 9, 56, 47)
    c.shade += emboss(cab, hi=0.0, lo=0.0, cast=0.32, cast_len=2) * ~cab
    c.paint(cab, "elec_grey")
    c.shade[cab] = (0.62 + (fbm(4, 3, 90602) - 0.5) * 0.08 + (white(90603) - 0.5) * 0.03)[cab]
    c.shade += emboss(cab, hi=0.2, lo=0.24) * cab
    # recessed breaker tray with three DIN rails
    tray = rect(7, 12, 37, 41)
    c.shade[tray] = 0.3
    inset(c, tray, 0.2, 0.1)
    c.paint(tray, "console")
    for k, y0 in enumerate((14, 27, 40)):
        rail = rect(8, y0 + 4, 35, 3)
        c.paint(rail, "galv")
        c.shade[rail] = np.array([0.72, 0.5, 0.3])[np.clip(YY - y0 - 4, 0, 2)][rail]
        for i in range(8):
            x = 9 + i * 4
            body = rect(x, y0, 3, 10)
            c.paint(body, "breaker")
            c.shade[body] = 0.68
            c.shade[body & (XX == x)] = 0.82
            c.shade[body & (XX == x + 2)] = 0.5
            up = r.random() > 0.15
            tog = rect(x, y0 + (3 if up else 6), 3, 2)
            c.paint(tog, "hz_black")
            c.shade[tog] = 0.35
            c.shade[y0 + (3 if up else 6), x] = 0.6
            if r.random() < 0.35:
                tag = rect(x, y0 + 1, 3, 1)
                c.paint(tag, ("btn_red", "btn_blue", "btn_yellow")[int(r.integers(0, 3))])
                c.shade[tag] = 0.6
        c.shade[y0 + 10, 9:41] -= 0.12
    # main isolator: dark plate, red rotary handle
    iso = rect(47, 13, 10, 15)
    c.paint(iso, "hz_black")
    c.shade[iso] = 0.5
    c.shade += emboss(iso, hi=0.2, lo=0.2, cast=0.2) * dilate(iso)
    hd = np.hypot(XX + 0.5 - 52, YY + 0.5 - 20.5)
    hring = hd < 3.6
    handle = ((np.abs(XX + 0.5 - 52) < 1.2) & (np.abs(YY + 0.5 - 20.5) < 6)) | hring
    c.paint(handle & iso, "btn_red")
    c.shade[handle & iso] = (0.6 - (XX + YY - 72) / 14.0)[handle & iso]
    c.shade[(handle & iso) & ~shift(handle, -1, 0)] -= 0.15
    # electric shock sign: black triangle, yellow field, lightning bolt
    tri = Pen().poly([(52, 31), (46, 43), (58, 43)]).mask()
    inner = Pen().poly([(52, 33.6), (48.2, 41.4), (55.8, 41.4)]).mask()
    c.paint(tri, "hz_black")
    c.shade[tri] = 0.3
    c.paint(inner, "hz_yellow")
    c.shade[inner] = 0.72
    bolt = Pen().line([(52.5, 34.5), (51, 38), (53, 38), (51.5, 41)], width=1).mask() & inner
    c.paint(bolt, "hz_black")
    c.shade[bolt] = 0.2
    # cable glands along the bottom where the conduits leave
    for xc in (10.5, 17.5, 50.5):
        g = disc(xc, 53.5, 2.2)
        c.paint(g, "hz_black")
        c.shade[g] = (0.45 - (XX + 0.5 - xc) / 8)[g]
    for sx, sy in ((5, 10), (57, 10), (5, 53), (57, 53)):
        stamp(c.shade, sx, sy, SCREW_HEAD, SCREW_SHADOW)
    st = rain_streaks(r, 4, 90604, ys=(56,), lmin=4, lmax=8, wmax=2)
    c.shade -= st * 0.16 + np.clip(fbm(3, 4, 90605) - 0.6, 0, 1) * 0.35
    scratches(c, r, 6, 0.08, mask=cab & ~tray)
    return c.render(dither=0.45, grain=0.2, seed=90606)


def door_loading():
    """Roller shutter: ribbed slats between side guides, a hazard-striped bottom rail."""
    r = rng(9070)
    c = Canvas("galv")
    gap = (XX == 63) | (YY == 63)
    guide = ((XX < 5) | (XX >= 59)) & ~gap
    head = (YY < 6) & ~guide & ~gap
    slats = ~guide & ~head & ~gap & (YY < 53)
    sy = (YY - 6) % 6
    prof = np.array([0.84, 0.68, 0.62, 0.58, 0.46, 0.14])
    c.shade = prof[sy] + (fbm(4, 3, 90701, aspect=(0.5, 4)) - 0.5) * 0.1 + (white(90702) - 0.5) * 0.04
    vision = slats & (YY >= 24) & (YY < 36) & (sy == 2) & (((XX - 9) % 5) < 3) & (XX >= 9) & (XX < 56)
    c.paint(vision, "void")
    c.shade[vision] = 0.25
    c.shade[shift(vision, 1, 0) & slats & ~vision] -= 0.1
    # head box over the roll
    c.paint(head, "sec_steel")
    c.shade[head] = np.array([0.42, 0.5, 0.52, 0.5, 0.46, 0.66])[np.clip(YY, 0, 5)][head]
    c.shade[(YY == 6) & ~guide] -= 0.25
    # guide channels
    gx = np.where(XX < 5, XX, 63 - XX)
    c.paint(guide, "sec_steel")
    c.shade[guide] = np.array([0.7, 0.58, 0.5, 0.22, 0.12])[np.clip(gx, 0, 4)][guide]
    for y in range(8, 56, 16):
        stamp(c.shade, 1, y, SCREW_HEAD, SCREW_SHADOW)
        stamp(c.shade, 60, y, SCREW_HEAD, SCREW_SHADOW)
    # bottom rail with worn hazard stripes and a rubber seal
    rail = (YY >= 53) & (YY < 60) & ~guide
    hazard_paint(c, rail, 90703, period=16, wear=0.82)
    c.shade[(YY == 53) & ~guide] += 0.15
    c.shade[(YY == 59) & ~guide] -= 0.15
    seal = (YY >= 60) & (YY < 63) & ~guide
    c.paint(seal, "hz_black")
    c.shade[seal] = 0.3
    c.shade[(YY == 60) & seal] = 0.45
    handle = rect(27, 49, 10, 3)
    c.paint(handle, "chrome")
    c.shade[handle] = np.array([0.82, 0.55, 0.3])[np.clip(YY - 49, 0, 2)][handle]
    c.shade[52, 27:37] -= 0.2
    for dx, dy in ((20, 18), (44, 44)):
        bump = np.exp(-(wrapd(XX, dx) ** 2 / 10 + wrapd(YY, dy) ** 2 / 7))
        c.shade += relief(-bump, 1.4) * slats
    scratches(c, r, 12, 0.12, lmin=4, lmax=12, mask=slats)
    c.shade -= np.clip(fbm(3, 4, 90704) - 0.5, 0, 1) * 0.4 + np.clip((YY - 36) / 18, 0, 1) * 0.12 * slats
    st = rain_streaks(r, 6, 90705, ys=(6, 7), lmin=10, lmax=30, wmax=2)
    c.shade -= st * 0.12 * slats
    c.paint(gap, "hz_black")
    c.shade[gap] = 0.05
    return c.render(dither=0.45, grain=0.2, seed=90706)


def floor_concrete_oily():
    """Workshop slab: saw-cut joints, a spreading oil patch, drips and tyre marks."""
    r = rng(9080)
    c = Canvas("floor_conc")
    c.shade = 0.5 + (fbm(3, 5, 90801) - 0.5) * 0.26 + (fbm(12, 3, 90802) - 0.5) * 0.12
    agg = white(90803)
    c.shade[agg < 0.04] -= 0.14
    c.shade[agg > 0.97] += 0.1
    # tyre tracks crossing the floor
    for y0, seed in ((14, 90804), (25, 90805)):
        ty = y0 + 2.5 * np.sin(2 * np.pi * (XX + 0.5) / S + y0)
        tr = np.abs(YY + 0.5 - ty) < 2.2
        c.shade -= (tr * (0.08 + 0.06 * ((XX + YY) % 3 == 0)) * (fbm(4, 2, seed) > 0.35))
    of = fbm(2, 4, 90806) * 0.8 + fbm(8, 2, 90807) * 0.2
    soft = np.clip((of - np.quantile(of, 0.7)) / 0.12, 0, 1)
    c.shade -= soft * 0.16
    oil = keep_big(erode(dilate(of > np.quantile(of, 0.87))), 1)
    for _ in range(9):                                         # drips round the patch
        oil |= disc(r.uniform(0, S), r.uniform(0, S), r.uniform(0.7, 1.7)) & (soft > 0.2)
    c.paint(oil, "oil")
    c.shade[oil] = (0.42 + (fbm(6, 3, 90808) - 0.5) * 0.35)[oil]
    sheen = oil & erode(oil) & (np.abs(fbm(4, 3, 90809) - 0.5) < 0.035)
    c.shade[sheen] += 0.3
    c.shade[tide_ring(oil)] += 0.06
    c.shade[(XX == 0) | (YY == 0)] = 0.1                      # saw-cut joints
    c.shade[(XX == 1) & (YY != 0)] += 0.08
    c.shade[(YY == 1) & (XX != 0)] += 0.08
    m = crack(r, 40, 52, 22, 0.4, wiggle=0.4, branch=0.1) & (XX > 1) & (YY > 1)
    draw_crack(c, m, 0.3, 0.08)
    c.shade -= np.clip(fbm(2, 4, 90810) - 0.6, 0, 1) * 0.5
    return c.render(dither=0.55, grain=0.45, seed=90811)


def floor_hazard():
    """Concrete painted with yellow and black hazard stripes, scuffed by traffic."""
    r = rng(9090)
    c = Canvas("floor_conc")
    c.shade = 0.5 + (fbm(3, 5, 90901) - 0.5) * 0.24 + (fbm(12, 3, 90902) - 0.5) * 0.1
    specks(c, 90903, 0.02, 0.18)
    path = np.clip(1 - np.abs(wrapd(XX + 0.5 + 6 * np.sin(2 * np.pi * YY / S), 40)) / 14, 0, 1)
    region = np.ones((S, S), bool)
    w = fbm(6, 4, 90904) + (white(90905) - 0.5) * 0.3 + path * 0.22
    stripe = ((XX + YY) % 16) < 8
    paint = region & (w < 0.8)
    c.paint(paint & stripe, "hz_yellow")
    c.paint(paint & ~stripe, "hz_black")
    c.shade[paint] = (0.6 + (fbm(8, 3, 90906) - 0.5) * 0.22)[paint]
    c.shade += emboss(paint, hi=0.05, lo=0.0, cast=0.1)
    c.shade -= path * 0.12
    for _ in range(14):                                        # black rubber scuffs
        m = crack(r, r.integers(0, S), r.integers(0, S), r.integers(3, 8), r.uniform(-0.3, 0.3),
                  wiggle=0.15, branch=0.0)
        c.mat[m] = mat(c, "oil")
        c.shade[m] = 0.35
    c.shade -= np.clip(fbm(3, 4, 90907) - 0.55, 0, 1) * 0.3
    return c.render(dither=0.5, grain=0.35, seed=90908)


def ceil_catwalk():
    """Looking up through a catwalk: bar grating on red-oxide beams, lamplight above."""
    r = rng(9100)
    c = Canvas("void")
    c.shade = 0.22 + (fbm(3, 4, 91001) - 0.5) * 0.2
    for lx, ly in ((20, 50), (50, 18)):
        c.shade += np.exp(-(wrapd(XX + 0.5, lx) ** 2 + wrapd(YY + 0.5, ly) ** 2) / 70) * 0.55
    by = YY % 32
    beam = by >= 25
    cross = (XX >= 40) & (XX < 46)
    bars = XX % 4 == 0
    rods = YY % 8 == 4
    grate = (bars | rods) & ~beam & ~cross
    c.shade += emboss(grate, hi=0.0, lo=0.0, cast=0.2) * ~grate
    c.paint(grate, "mesh")
    c.shade[grate] = np.where(bars, 0.5, 0.4)[grate] + (fbm(8, 3, 91002) - 0.5)[grate] * 0.14
    c.shade[grate & bars & rods] = 0.6
    # beams under the grating
    c.paint(cross, "oxide")
    c.shade[cross] = np.array([0.72, 0.6, 0.56, 0.52, 0.44, 0.26])[np.clip(XX - 40, 0, 5)][cross]
    c.shade[((XX == 46) | (XX == 47)) & ~beam] -= 0.15
    c.paint(beam, "oxide")
    c.shade[beam] = np.array([0.74, 0.64, 0.6, 0.56, 0.52, 0.44, 0.24])[np.clip(by - 25, 0, 6)][beam]
    c.shade[(by == 0) | (by == 1)] -= np.where(by == 0, 0.2, 0.08)[(by == 0) | (by == 1)]
    for x in range(5, S, 16):
        for y in (27, 59):
            stamp(c.shade, x, y, BOLT_HEAD, BOLT_SHADOW)
    rust = (beam | cross) & (fbm(5, 4, 91003) + (white(91004) - 0.5) * 0.3 > 0.78)
    c.paint(rust, "rust")
    c.shade -= np.clip(fbm(3, 4, 91005) - 0.55, 0, 1) * 0.4
    st = rain_streaks(r, 4, 91006, ys=(31,), lmin=3, lmax=8, wmax=1)
    c.shade -= st * 0.1
    return c.render(dither=0.5, grain=0.2, seed=91007)


def ceil_duct():
    """A big galvanised air duct with flanged joints and trapeze hangers, on a dark slab."""
    r = rng(9110)
    c = Canvas("ceil_conc")
    c.shade = 0.46 + (fbm(3, 5, 91101) - 0.5) * 0.3 + (white(91102) - 0.5) * 0.08
    specks(c, 91103, 0.02, 0.2)
    duct = (XX >= 14) & (XX < 50)
    for k, v in enumerate((0.3, 0.2, 0.1, 0.05)):
        c.shade[XX == 50 + k] -= v
    c.paint(duct, "galv")
    c.shade[duct] = (0.6 + (fbm(4, 3, 91104) - 0.5) * 0.12 + (fbm(16, 2, 91105) - 0.5) * 0.04)[duct]
    # cross-break creases stiffening each section
    crease = Pen()
    for y0 in (0, 32):
        crease.line([(15, y0 + 1), (48, y0 + 28)]).line([(48, y0 + 1), (15, y0 + 28)])
    cm = crease.mask() & duct
    c.shade[cm] += 0.1
    c.shade[shift(cm, 0, 1) & ~cm & duct] -= 0.08
    c.shade[duct & (XX == 14)] = 0.88
    c.shade[duct & (XX == 15)] += 0.08
    c.shade[duct & (XX == 48)] -= 0.08
    c.shade[duct & (XX == 49)] = 0.28
    by = YY % 32
    fl = (by >= 29) & (XX >= 12) & (XX < 52)
    c.paint(fl, "galv")
    c.shade[fl] = np.array([0.86, 0.62, 0.34])[np.clip(by - 29, 0, 2)][fl]
    c.shade[(by == 0) & (XX >= 12) & (XX < 52)] -= 0.12
    for y0 in (0, 32):
        for x in range(16, 48, 8):
            c.shade[y0 + 30, x] = 0.98
            c.shade[y0 + 31, x] = 0.2
    hang = (by >= 23) & (by < 26) & (XX >= 6) & (XX < 58)
    c.paint(hang, "sec_steel")
    c.shade[hang] = np.array([0.66, 0.46, 0.26])[np.clip(by - 23, 0, 2)][hang]
    c.shade[(by == 26) & (XX >= 6) & (XX < 58)] -= 0.15
    for y0 in (0, 32):
        for hx in (7, 55):
            nut = rect(hx, y0 + 22, 2, 5)
            c.paint(nut, "chrome")
            c.shade[nut] = np.where(XX == hx, 0.75, 0.42)[nut]
    for dx, dy in ((24, 12), (40, 46)):
        bump = np.exp(-(wrapd(XX, dx) ** 2 / 8 + wrapd(YY, dy) ** 2 / 8))
        c.shade += relief(-bump, 1.5) * duct
    c.shade -= np.clip(fbm(3, 4, 91106) - 0.55, 0, 1) * 0.4
    return c.render(dither=0.5, grain=0.25, seed=91107)


def trim_hazard():
    """Steel stair riser: knurled nosing over a worn hazard band."""
    r = rng(9120)
    c = Canvas("sec_steel")
    c.shade = 0.52 + (fbm(4, 4, 91201) - 0.5) * 0.14 + (white(91202) - 0.5) * 0.05
    nose = YY < 8
    c.paint(nose, "plate")
    prof = np.array([0.9, 0.76, 0.68, 0.64, 0.6, 0.56, 0.46, 0.24])
    c.shade[nose] = (prof[np.clip(YY, 0, 7)] + np.where((XX + YY) % 3 == 0, 0.08, 0.0)
                     * ((YY >= 2) & (YY < 6)))[nose]
    c.shade[YY == 8] -= 0.28
    c.shade[YY == 9] -= 0.1
    band = (YY >= 11) & (YY < 27)
    hazard_paint(c, band, 91203, period=16, wear=0.8)
    c.shade[YY == 10] += 0.1
    c.shade[YY == 27] -= 0.15
    for x in (6, 38):
        stamp(c.shade, x, 44, BOLT_HEAD, BOLT_SHADOW)
    scuffs(c, r, 14, 9, 30, 0.2)
    scratches(c, r, 10, 0.12, mask=~nose)
    c.shade[nose & (YY < 2) & (white(91204) < 0.15)] -= 0.3
    c.shade -= np.clip((YY - 52) / 11, 0, 1) * 0.16 + np.clip(fbm(3, 4, 91205) - 0.55, 0, 1) * 0.4
    return c.render(dither=0.5, grain=0.3, seed=91206)


TEXTURES += [
    ("wall_steel_painted", "Painted Steel", "wall", wall_steel_painted),
    ("wall_riveted", "Riveted Plates", "wall", wall_riveted),
    ("wall_insulated", "Insulated Panels", "wall", wall_insulated),
    ("wall_pipes_vertical", "Pipe Bank", "wall", wall_pipes_vertical),
    ("wall_boiler", "Boiler Furnace", "wall", wall_boiler),
    ("wall_fusebox", "Fuse Panel", "wall", wall_fusebox),
    ("door_loading", "Loading Bay Door", "door", door_loading),
    ("floor_concrete_oily", "Oily Concrete", "floor", floor_concrete_oily),
    ("floor_hazard", "Hazard Stripe Floor", "floor", floor_hazard),
    ("ceil_catwalk", "Catwalk Ceiling", "ceiling", ceil_catwalk),
    ("ceil_duct", "Air Duct Ceiling", "ceiling", ceil_duct),
    ("trim_hazard", "Hazard Step", "trim", trim_hazard),
]


# ---------------------------------------------------------------------------
# Military pack
# ---------------------------------------------------------------------------

PAL.update({
    "olive":        ramp("1f2216 2f3322 404530 525a40 646d4f 767f5f 868e6e", 9),
    "olive_pale":   ramp("4a4c3e 66695a 83867a 9c9e8e aeb09f bbbcaa", 8),
    "burlap":       ramp("2e2618 47392a 61503a 7a674b 8e7a5a a08c6a", 8),
    "camo_green":   ramp("1a2212 28341a 3a4824 4c5c2e 5e6e3a", 6),
    "camo_brown":   ramp("2a1e12 3e2c1a 543c24 684c2e 7a5c3a", 6),
    "camo_tan":     ramp("4e4630 6a5e42 847658 9a8c6c", 5),
    "net":          ramp("121310 1c1e18 282a22 34372c", 4),
    "stencil":      ramp("6e6e64 8e8e82 aaa99c bcbbad", 4),
    "rubber":       ramp("131416 1c1e20 26282b 313437 3d4044 4a4e52 585c60", 8),
    "floor_olive":  ramp("24271f 353b30 484f42 5b6354 6d7566 7f8777", 8),
    "deck":         ramp("1d2020 2c302f 3c4140 4d5351 5f6562 71776f", 8),
})


def stencil(c, m, name, seed, shade=0.66, wear=0.86):
    """Spray-painted stencil marking: uneven paint, a little overspray, worn spots."""
    m = m & ~(fbm(8, 3, seed) + (white(seed + 1) - 0.5) * 0.3 > wear)
    c.paint(m, name)
    c.shade[m] = (shade + (fbm(8, 2, seed + 2) - 0.5) * 0.14 + (white(seed + 3) - 0.5) * 0.08)[m]
    c.shade[dilate(m) & ~m & (white(seed + 4) < 0.3)] += 0.05
    return m


def star_pts(cx, cy, rad, k=0.42):
    """Points of a five-pointed star, tip up."""
    return [(cx + math.cos(-math.pi / 2 + i * math.pi / 5) * (rad if i % 2 == 0 else rad * k),
             cy + math.sin(-math.pi / 2 + i * math.pi / 5) * (rad if i % 2 == 0 else rad * k)) for i in range(10)]


def wall_blast():
    """Blast wall: thick concrete courses with deep V-joints, strapped by bolted steel channel."""
    r = rng(9210)
    c = Canvas("conc_cool")
    ly = YY % 32
    tone = r.normal(0, 0.04, 2)
    c.shade = 0.56 + tone[YY // 32] + (fbm(4, 5, 92101) - 0.5) * 0.26 + (fbm(16, 2, 92102) - 0.5) * 0.1
    specks(c, 92103, 0.014, 0.22)
    for k, v in ((0, -0.38), (1, 0.12), (2, 0.06), (29, -0.06), (30, -0.14), (31, -0.26)):
        c.shade[ly == k] += v
    # bullet pocks and a scorch mark
    pocks = np.zeros((S, S), bool)
    for _ in range(9):
        pocks |= disc(r.uniform(0, S), r.uniform(0, S), r.uniform(0.8, 1.6))
    pocks &= (XX < 24) | (XX >= 41)
    c.paint(pocks, "conc_patch")
    c.shade[pocks] = 0.3
    c.shade += emboss(~pocks, hi=0.14, lo=0.06) * dilate(pocks)
    burn = np.clip(1 - np.hypot(wrapd(XX + 0.5, 50) / 13, wrapd(YY + 0.5, 44) / 16), 0, 1) * (0.5 + 0.5 * fbm(6, 3, 92104))
    c.shade -= burn * 0.5
    c.paint(burn > 0.62, "soot")
    # bolted steel channel strapping the courses together
    ch = (XX >= 26) & (XX < 38)
    c.paint(ch, "sec_steel")
    prof = np.array([0.84, 0.7, 0.5, 0.42, 0.4, 0.4, 0.4, 0.4, 0.38, 0.34, 0.62, 0.26])
    c.shade[ch] = (prof[np.clip(XX - 26, 0, 11)] + (fbm(4, 3, 92105, aspect=(0.5, 4)) - 0.5) * 0.1)[ch]
    c.shade[(XX == 38) | (XX == 39)] -= np.where(XX == 38, 0.3, 0.14)[(XX == 38) | (XX == 39)]
    st = np.zeros((S, S))
    for y in (6, 22, 38, 54):
        stamp(c.shade, 30, y, BOLT_HEAD, BOLT_SHADOW)
        streak(st, r, 31, y + 4, r.integers(6, 14), width=2, strength=0.9, wander=0.0)
    st *= 0.5 + 0.5 * fbm(8, 2, 92106, aspect=(2, 0.25))
    c.paint((st + (BAYER - 0.5) * 0.3 > 0.5) & ch, "rust")
    st2 = rain_streaks(r, 6, 92107, ys=(3, 35), lmin=8, lmax=22)
    c.shade -= st * 0.1 + st2 * 0.18 * ~ch + np.clip(fbm(3, 4, 92108) - 0.55, 0, 1) * 0.4
    return c.render(dither=0.55, grain=0.4, seed=92109)


def wall_olive():
    """Barracks block wall: pale olive paint above a dark olive dado and a black line."""
    r = rng(9220)
    c = Canvas("olive_pale")
    bid, face, ux, uy = brick_layout(bw=16, bh=8, mortar=1, stagger=8)
    lower = YY >= 38
    c.paint(lower, "olive")
    tone = r.normal(0, 0.025, int(bid.max()) + 1)
    c.shade = 0.64 + np.where(face, tone[bid], -0.07) + (fbm(4, 4, 92201) - 0.5) * 0.12 + (fbm(16, 2, 92202) - 0.5) * 0.05
    c.shade[lower] -= 0.04
    c.shade += emboss(face, hi=0.08, lo=0.12, cast=0.12)
    specks(c, 92203, 0.03, 0.08, face)
    line = (YY >= 36) & (YY < 38)
    c.paint(line, "hz_black")
    c.shade[line] = 0.45
    bias = np.where(YY > 54, 0.12, 0.0) + np.where(lower, 0.04, -0.06)
    chip_paint(c, np.ones((S, S), bool), 92204, 0.86, bias, under="conc_cool", rusty=False)
    st = rain_streaks(r, 5, 92205, lmin=10, lmax=24, wmax=2, smin=0.3, smax=0.6)
    c.shade -= st * 0.14 + np.clip(fbm(3, 4, 92206) - 0.55, 0, 1) * 0.35
    scuffs(c, r, 14, 46, 63, 0.18)
    return c.render(dither=0.5, grain=0.25, seed=92207)


def wall_armory():
    """Armory wall: olive steel panels with stencilled star, codes and cartridge markings."""
    r = rng(9230)
    c = Canvas("olive")
    c.shade = 0.55 + (fbm(4, 4, 92301) - 0.5) * 0.12 + (fbm(16, 2, 92302) - 0.5) * 0.04 + (white(92303) - 0.5) * 0.04
    seam = (XX % 32 == 31) | (YY == 63)
    c.shade += emboss(~seam, hi=0.14, lo=0.16)
    c.shade[seam] = 0.08
    for x0 in (0, 32):
        for sx, sy in ((3, 3), (26, 3), (3, 58), (26, 58)):
            stamp(c.shade, x0 + sx, sy, SCREW_HEAD, SCREW_SHADOW)
    star = Pen().poly(star_pts(15.5, 15, 9.5)).mask()
    stencil(c, star, "stencil", 92304, 0.7)
    code = np.zeros((S, S), bool)
    for x, w in ((36, 4), (42, 5), (49, 3), (54, 5)):
        code |= rect(x, 9, w, 9)
    code &= ~((YY == 13) & (XX % 2 == 0))                     # stencil bridges
    stencil(c, code, "stencil", 92305, 0.66)
    stencil(c, rect(36, 21, 23, 2), "stencil", 92306, 0.6)
    stencil(c, (YY >= 28) & (YY < 31) & ~seam, "hz_yellow", 92307, 0.6, wear=0.8)
    shells = np.zeros((S, S), bool)
    for x in (39, 46, 53):
        tip = Pen().poly([(x, 41), (x + 0.6, 38), (x + 2, 35.5), (x + 3.4, 38), (x + 4, 41)]).mask()
        shells |= tip | rect(x, 42, 4, 12) | rect(x - 1, 54, 6, 2)
    stencil(c, shells, "hz_yellow", 92308, 0.66)
    frame = rect(6, 38, 20, 15) & ~rect(7, 39, 18, 13)
    label = bars(r, 41, 9, 23, h=2, wmin=3, wmax=6) | bars(r, 45, 9, 21, h=1) | bars(r, 48, 9, 22, h=1)
    stencil(c, frame | label, "stencil", 92309, 0.62)
    chip_paint(c, ~seam, 92310, 0.86, np.where(YY > 56, 0.08, 0.0))
    st = rain_streaks(r, 6, 92311, ys=(4, 59), lmin=4, lmax=14, wmax=1)
    c.shade -= st * 0.14 + np.clip(fbm(3, 4, 92312) - 0.55, 0, 1) * 0.4
    scratches(c, r, 10, 0.1)
    return c.render(dither=0.5, grain=0.25, seed=92313)


def wall_camo():
    """Camouflage netting with leafy garnish in three colours, hung over a dark wall."""
    r = rng(9240)
    c = Canvas("olive")
    c.shade = 0.2 + (fbm(3, 4, 92401) - 0.5) * 0.16
    cord = ((XX + YY) % 8 == 0) | ((XX - YY) % 8 == 0)
    c.shade += emboss(cord, hi=0.0, lo=0.0, cast=0.12) * ~cord
    c.paint(cord, "net")
    c.shade[cord] = 0.62
    cid, d1, d2 = voronoi(10, 10, 92402, jitter=0.9, warp=3)
    n = 100
    kind = r.choice(3, n, p=(0.45, 0.35, 0.2))
    tone = r.normal(0, 0.07, n)
    keep = r.random(n) < 0.8
    edge = d2 - d1 > 0.9 + (white(92403) - 0.5) * 1.2
    on = keep[cid] & edge & (fbm(3, 3, 92404) + (white(92405) - 0.5) * 0.1 > 0.3)
    on = erode(dilate(on)) & edge
    c.shade += emboss(on, hi=0.0, lo=0.0, cast=0.3, cast_len=2) * ~on
    for k, name in enumerate(("camo_green", "camo_brown", "camo_tan")):
        c.paint(on & (kind[cid] == k), name)
    dome = np.clip((d2 - d1) / 5, 0, 1)
    sh = 0.52 + tone[cid] + dome * 0.12 + relief(dome, 1.2) + (fbm(12, 2, 92406) - 0.5) * 0.18
    c.shade[on] = sh[on]
    c.shade[on & (white(92407) < 0.05)] -= 0.2                 # leaf cut slits
    tied = cord & on & (white(92408) < 0.3)
    c.paint(tied, "net")
    c.shade[tied] = 0.4
    return c.render(dither=0.5, grain=0.3, seed=92409)


def wall_sandbags():
    """Stacked sandbags in a running bond: burlap pillows, stitched seams, one leaking."""
    r = rng(9250)
    c = Canvas("burlap")
    c.shade = np.full((S, S), 0.1) + (fbm(4, 3, 92501) - 0.5) * 0.08
    bags = np.zeros((S, S), bool)
    for k in range(4):
        yc = 16 * k + 8
        off = 16 * (k % 2) + int(r.integers(-3, 4))
        lx = (XX + 0.5 - off) % 32
        u = lx / 16.0 - 1
        v = (YY + 0.5 - yc) / 7.8
        vv = v - 0.14 * (1 - u * u)
        inside = (np.abs(u) ** 4 + np.abs(vv) ** 2.2) < 1
        bid = ((XX - off) % S) // 32
        tone = r.normal(0, 0.05, 2)[bid]
        sh = 0.6 + tone - vv * 0.22 - np.abs(u) ** 6 * 0.3 + np.where(vv > 0.55, -(vv - 0.55) * 0.6, 0)
        fold = (u > 0.7) & (np.sin((v + u * 0.4) * 9) > 0.6)
        sh = np.where(fold, sh - 0.12, sh)
        seam = (np.abs(vv + 0.55) < 0.08) & (XX % 3 != 0) & (np.abs(u) < 0.8)
        sh = np.where(seam, sh - 0.14, sh)
        c.shade[inside] = sh[inside]
        bags |= inside
    weave = np.where((XX + YY) % 2 == 0, 0.035, -0.035) + np.where(XX % 4 == 0, -0.03, 0.0)
    c.shade += weave * bags + (fbm(8, 3, 92502) - 0.5) * 0.16 * bags
    c.shade += emboss(bags, hi=0.0, lo=0.0, cast=0.2) * ~bags
    dirt = (fbm(3, 4, 92504) - 0.5) + (YY % 16) / 32.0
    c.shade -= np.clip(dirt, 0, 1) * 0.3 * bags
    return c.render(dither=0.5, grain=0.35, seed=92505)


def wall_command():
    """Command console: a radar scope, a map plot, guarded switches and lamps on olive steel."""
    r = rng(9260)
    c = Canvas("olive")
    c.shade = 0.52 + (fbm(4, 4, 92601) - 0.5) * 0.1 + (white(92602) - 0.5) * 0.04
    seam = (XX == 63) | (YY == 63)
    c.shade += emboss(~seam, hi=0.14, lo=0.16)
    c.shade[seam] = 0.06
    # radar scope
    cx, cy, rad = 16, 18, 11.5
    ox, oy = XX + 0.5 - cx, YY + 0.5 - cy
    d = np.hypot(ox, oy)
    bez = (d < rad + 2.2) & (d >= rad)
    scr = d < rad
    c.shade += emboss(bez | scr, hi=0.0, lo=0.0, cast=0.32, cast_len=2) * ~(bez | scr)
    c.paint(bez, "console")
    c.shade[bez] = (0.5 - (ox + oy) / (rad * 2.2))[bez]
    c.paint(scr, "screen_green")
    g = 0.12 + np.where((np.abs(d - rad / 3) < 0.5) | (np.abs(d - rad * 2 / 3) < 0.5), 0.22, 0.0)
    g = np.where((np.abs(ox) < 0.5) | (np.abs(oy) < 0.5), np.maximum(g, 0.3), g)
    diff = (-0.7 - np.arctan2(oy, ox)) % (2 * np.pi)
    g += np.exp(-diff / 0.5) * 0.45
    g = np.where(diff < 0.12, 0.98, g)
    c.shade[scr] = g[scr]
    for bx, by in ((20, 13), (10, 22), (22, 24)):
        c.shade[by:by + 2, bx:bx + 2] = np.where(scr[by:by + 2, bx:bx + 2], 0.95, c.shade[by:by + 2, bx:bx + 2])
    # map plot
    mp = rect(34, 6, 26, 24)
    c.shade += emboss(mp, hi=0.0, lo=0.0, cast=0.3, cast_len=2) * ~mp
    frm = rect(33, 5, 28, 26) & ~mp
    c.paint(frm, "console")
    c.shade[frm] = 0.55
    c.paint(mp, "screen_green")
    lx, ly = XX - 34, YY - 6
    g = 0.12 + (((lx % 6) == 0) | ((ly % 6) == 0)) * 0.12
    coast = Pen().line([(34, 12), (39, 14), (42, 19), (47, 18), (50, 23), (55, 22), (60, 27)], width=1).mask()
    g = np.where(coast, 0.75, g)
    route = Pen().line([(38, 26), (44, 24), (52, 12), (57, 9)], width=1).mask() & ((XX + YY) % 3 != 0)
    g = np.where(route, 0.95, g)
    c.shade[mp] = g[mp]
    c.shade[mp & (lx + ly < 4)] += 0.1
    # guarded switches with stencil labels
    for k in range(4):
        x = 6 + k * 13
        base = rect(x, 37, 8, 10)
        c.paint(base, "hz_black")
        c.shade[base] = 0.4
        c.shade += emboss(base, hi=0.15, lo=0.2, cast=0.25) * dilate(base)
        guard = rect(x + 1, 38, 6, 4 if k != 2 else 8)
        c.paint(guard, "btn_red")
        c.shade[guard] = np.where(YY == 38, 0.8, 0.55)[guard]
        if k == 2:
            lev = rect(x + 3, 43, 2, 3)
            c.paint(lev, "chrome")
            c.shade[lev] = 0.8
        lab = rect(x, 49, 8, 2)
        c.paint(lab, "stencil")
        c.shade[lab] = 0.55
    for k in range(6):
        led = rect(7 + k * 9, 56, 3, 3)
        c.paint(led, ("btn_green", "led_amber", "btn_green", "led_red", "btn_green", "led_amber")[k])
        on = r.random() < 0.7
        c.shade[led] = 0.9 if on else 0.3
        c.shade += emboss(led, hi=0.0, lo=0.0, cast=0.2) * dilate(led)
    chip_paint(c, ~seam & ~bez & ~scr & ~mp & ~frm, 92603, 0.9)
    c.shade -= np.clip(fbm(3, 4, 92604) - 0.6, 0, 1) * 0.35
    return c.render(dither=0.45, grain=0.18, seed=92605)


def door_blast():
    """Blast door: olive armour plate in a hazard-striped frame, hinges and a locking wheel."""
    r = rng(9270)
    c = Canvas("olive")
    c.shade = 0.52 + (fbm(4, 3, 92701) - 0.5) * 0.12 + (white(92702) - 0.5) * 0.04
    gap = (XX == 63) | (YY == 63)
    frame = ((XX < 6) | (XX >= 58) | (YY < 6) | (YY >= 58)) & ~gap
    hazard_paint(c, frame, 92703, period=16, wear=0.86)
    c.shade += emboss(frame, hi=0.2, lo=0.24, cast=0.34, cast_len=2)
    leaf = ~frame & ~gap
    for y0 in (10, 48):
        band = leaf & (YY >= y0) & (YY < y0 + 6) & (XX >= 10) & (XX < 54)
        c.shade[band] += 0.06
        c.shade += emboss(band, hi=0.2, lo=0.22, cast=0.25) * leaf
        for x in range(13, 54, 8):
            stamp(c.shade, x, y0 + 2, RIVET_HEAD, RIVET_SHADOW)
    for hy in (12, 44):
        hinge = rect(2, hy, 8, 9)
        c.paint(hinge, "deck")
        c.shade[hinge] = (0.55 + np.where(XX == 2, 0.25, 0.0) + np.where(YY == hy, 0.15, 0.0))[hinge]
        c.shade += emboss(hinge, hi=0.0, lo=0.24, cast=0.3, cast_len=2) * ~hinge
        c.shade[hy + 4, 3:9] -= 0.25
    for ly0 in (22, 38):
        dog = rect(53, ly0, 8, 4)
        c.paint(dog, "chrome")
        c.shade[dog] = (cyl((YY - ly0 - 1.5) / 2.2) * 0.8)[dog]
        c.shade += emboss(dog, hi=0.0, lo=0.0, cast=0.3) * ~dog
    ox, oy = XX + 0.5 - 32, YY + 0.5 - 32
    d = np.hypot(ox, oy)
    ring = np.abs(d - 9) < 1.4
    spokes = (d < 9) & ((np.abs(ox - oy) < 1.1) | (np.abs(ox + oy) < 1.1))
    hub = d < 3
    wheel = ring | spokes | hub
    c.shade += emboss(wheel, hi=0.0, lo=0.0, cast=0.32, cast_len=2) * ~wheel
    c.paint(wheel, "deck")
    c.shade[wheel] = (0.6 - (ox + oy) / 30 + np.where(hub, 0.1, 0.0))[wheel]
    c.shade[ring & (ox + oy < -8)] += 0.2
    c.paint(d < 1.2, "chrome")
    c.shade[d < 1.2] = 0.9
    code = (bars(r, 19, 12, 30, h=3, wmin=2, wmax=4) | rect(12, 24, 14, 1))
    stencil(c, code & leaf, "stencil", 92704, 0.6)
    chip_paint(c, leaf & ~wheel, 92705, 0.86)
    c.paint(gap, "hz_black")
    c.shade[gap] = 0.04
    st = rain_streaks(r, 8, 92706, ys=(16, 54), lmin=4, lmax=12, wmax=1)
    c.shade -= st * 0.14 * leaf + np.clip(fbm(3, 4, 92707) - 0.55, 0, 1) * 0.4
    scratches(c, r, 10, 0.1, mask=leaf)
    return c.render(dither=0.5, grain=0.25, seed=92708)


def door_hangar():
    """Hangar door leaf: ribbed sheet steel, stiffening rails, a striped bottom edge."""
    r = rng(9280)
    c = Canvas("deck")
    prof = np.array([0.52, 0.52, 0.52, 0.86, 0.72, 0.64, 0.28, 0.44])
    c.shade = prof[XX % 8] + (fbm(4, 3, 92801, aspect=(0.5, 4)) - 0.5) * 0.12 + (white(92802) - 0.5) * 0.04
    gap = (XX == 63) | (YY == 63)
    edge = (XX >= 59) & ~gap
    c.shade[edge] = np.array([0.8, 0.6, 0.5, 0.3])[np.clip(XX - 59, 0, 3)][edge]
    track = YY < 4
    c.paint(track, "sec_steel")
    c.shade[track] = np.array([0.3, 0.5, 0.6, 0.35])[np.clip(YY, 0, 3)][track]
    c.shade[(YY == 4) | (YY == 5)] -= np.where(YY == 4, 0.25, 0.1)[(YY == 4) | (YY == 5)]
    for y0 in (18, 40):
        rail = (YY >= y0) & (YY < y0 + 5) & ~gap
        c.shade[rail] = np.array([0.84, 0.66, 0.6, 0.54, 0.26])[np.clip(YY - y0, 0, 4)][rail]
        c.shade[(YY == y0 + 5) | (YY == y0 + 6)] -= np.where(YY == y0 + 5, 0.24, 0.1)[(YY == y0 + 5) | (YY == y0 + 6)]
        for x in range(4, 58, 8):
            stamp(c.shade, x, y0 + 1, SCREW_HEAD, SCREW_SHADOW)
    marker = (YY >= 27) & (YY < 35) & (XX >= 6) & (XX < 40)
    num = marker & ~rect(8, 28, 30, 6)
    num |= bars(r, 29, 10, 36, h=4, wmin=3, wmax=7) & marker
    stencil(c, num, "stencil", 92803, 0.68)
    bottom = (YY >= 54) & (YY < 61) & ~gap
    hazard_paint(c, bottom, 92804, period=16, wear=0.84)
    c.shade[(YY == 54) & ~gap] += 0.12
    seal = (YY >= 61) & (YY < 63) & ~gap
    c.paint(seal, "hz_black")
    c.shade[seal] = 0.28
    bias = np.where(prof[XX % 8] > 0.8, 0.1, 0.0)
    chip_paint(c, ~track & ~bottom & ~seal & ~gap, 92805, 0.86, bias)
    st = rain_streaks(r, 9, 92806, ys=(6, 23, 45), lmin=8, lmax=22, wmax=2)
    c.paint((st + (BAYER - 0.5) * 0.3 > 0.6) & ~bottom & ~track, "rust_stain")
    c.shade -= st * 0.16 + np.clip(fbm(3, 4, 92807) - 0.55, 0, 1) * 0.4
    c.paint(gap, "hz_black")
    c.shade[gap] = 0.04
    return c.render(dither=0.5, grain=0.25, seed=92808)


def floor_rubber():
    """Black rubber matting with raised coin studs and pale dust in the hollows."""
    r = rng(9290)
    c = Canvas("rubber")
    c.shade = 0.42 + (fbm(3, 4, 92901) - 0.5) * 0.1 + (white(92902) - 0.5) * 0.04
    row = YY // 8
    dx = ((XX + 0.5 - 4 * (row % 2)) % 8) - 4
    dy = (YY + 0.5) % 8 - 4
    d = np.hypot(dx, dy)
    stud = d < 2.7
    joint = (XX % 32 == 0) | (YY % 32 == 0)
    dust = np.clip(fbm(4, 4, 92903) - 0.45, 0, 1) * 0.5 + (white(92904) < 0.03) * 0.15
    c.shade += dust * ~stud
    c.shade[(d >= 2.7) & (d < 3.6) & (dx + dy > 0)] -= 0.14
    c.shade[(d >= 2.7) & (d < 3.6) & (dx + dy < -1)] += 0.06
    c.shade[stud] = (0.62 - (dx + dy) / 8 + (fbm(8, 2, 92905) - 0.5) * 0.1)[stud]
    worn = np.clip(1 - np.abs(wrapd(XX + 0.5 + 5 * np.sin(2 * np.pi * YY / S), 30)) / 12, 0, 1)
    c.shade[stud] += (worn * 0.14)[stud]
    c.shade[joint] = 0.1
    c.shade[shift(joint, 1, 1) & ~joint] += 0.08
    scratches(c, r, 8, 0.12, mask=~joint)
    return c.render(dither=0.45, grain=0.25, seed=92906)


def painted_floor(c, r, seed):
    """Epoxy-painted concrete slab worn back to concrete along a walkway (shared)."""
    c.shade = 0.56 + (fbm(3, 5, seed) - 0.5) * 0.16 + (fbm(12, 3, seed + 1) - 0.5) * 0.06 + (white(seed + 2) - 0.5) * 0.03
    path = np.clip(1 - np.abs(wrapd(XX + 0.5 + 7 * np.sin(2 * np.pi * (YY + seed % 17) / S), 22)) / 16, 0, 1)
    w = fbm(5, 4, seed + 3) + (white(seed + 4) - 0.5) * 0.16 + path * 0.24
    bare = keep_big(erode(dilate(w > 0.82)), 1)
    c.paint(bare, "floor_conc")
    c.shade[bare] = (0.5 + (fbm(12, 2, seed + 5) - 0.5) * 0.2 + (white(seed + 6) - 0.5) * 0.2)[bare]
    c.shade += emboss(~bare, hi=0.06, lo=0.0, cast=0.12) * dilate(bare)
    c.shade -= path * 0.06
    for _ in range(8):
        m = crack(r, r.integers(0, S), r.integers(0, S), r.integers(3, 7), r.uniform(-0.4, 0.4), wiggle=0.15, branch=0.0)
        c.mat[m] = mat(c, "rubber")
        c.shade[m] = 0.3
    c.shade[(XX == 0) | (YY == 0)] = 0.14
    c.shade[(XX == 1) & (YY != 0)] += 0.08
    c.shade[(YY == 1) & (XX != 0)] += 0.08
    c.shade -= np.clip(fbm(3, 4, seed + 7) - 0.55, 0, 1) * 0.35
    return bare


def floor_painted():
    """Olive-grey painted concrete floor, worn through along a walkway."""
    r = rng(9300)
    c = Canvas("floor_olive")
    painted_floor(c, r, 93001)
    return c.render(dither=0.5, grain=0.3, seed=93009)


def floor_marked():
    """Painted concrete floor with a yellow guide line down the middle."""
    r = rng(9310)
    c = Canvas("floor_olive")
    bare = painted_floor(c, r, 93101)
    line = (XX >= 28) & (XX < 36) & (XX != 0) & (YY != 0)
    lw = fbm(8, 3, 93111) + (white(93112) - 0.5) * 0.3
    paint = line & ~bare & (lw < 0.84)
    c.paint(paint, "hz_yellow")
    c.shade[paint] = (0.6 + (fbm(8, 3, 93113) - 0.5) * 0.18)[paint]
    c.shade[paint & ((XX == 28) | (XX == 35))] -= 0.08
    return c.render(dither=0.5, grain=0.3, seed=93119)


def floor_steel_deck():
    """Welded steel deck plates in worn olive paint, bare metal along the walkway."""
    r = rng(9320)
    c = Canvas("olive")
    pid = (YY // 32) * 2 + XX // 32
    tone = r.normal(0, 0.04, 4)
    c.shade = 0.5 + tone[pid] + (fbm(4, 4, 93201) - 0.5) * 0.12 + (white(93202) - 0.5) * 0.04
    wx, wy = XX % 32 < 2, YY % 32 < 2
    weld = wx | wy
    path = np.clip(1 - np.abs(wrapd(YY + 0.5 + 6 * np.sin(2 * np.pi * XX / S), 44)) / 14, 0, 1)
    w = fbm(6, 4, 93203) + (white(93204) - 0.5) * 0.14 + path * 0.26
    bare = keep_big(erode(dilate(w > 0.84)), 1) & ~weld
    c.paint(bare, "plate")
    c.shade[bare] = (0.56 + (fbm(16, 2, 93205, aspect=(4, 0.5)) - 0.5) * 0.2)[bare]
    c.shade += emboss(~bare, hi=0.05, lo=0.0, cast=0.12) * dilate(bare)
    c.paint(weld, "deck")
    ripple = np.where(wx & ~wy, YY % 3 == 0, XX % 3 == 0)
    c.shade[weld] = np.where(ripple, 0.72, 0.48)[weld]
    c.shade += emboss(weld, hi=0.1, lo=0.14, cast=0.14) * ~weld
    for ox in (0, 32):
        for oy in (0, 32):
            for bx, by in ((7, 7), (24, 7), (7, 24), (24, 24)):
                hole = disc(ox + bx + 0.5, oy + by + 0.5, 1.6)
                c.paint(hole, "deck")
                c.shade[hole] = 0.42
                c.shade[shift(hole, -1, -1) & ~hole] -= 0.1
                c.shade[shift(hole, 1, 1) & ~hole] += 0.08
                c.shade[oy + by, ox + bx] = 0.25
    scratches(c, r, 16, 0.12, mask=~weld)
    c.shade -= np.clip(fbm(3, 4, 93206) - 0.55, 0, 1) * 0.4
    return c.render(dither=0.5, grain=0.25, seed=93207)


def ceil_bunker():
    """Bunker ceiling: board-marked concrete, a steel beam and a strip of caged lamps."""
    r = rng(9330)
    c = Canvas("ceil_conc")
    c.shade = 0.5 + (fbm(3, 5, 93301) - 0.5) * 0.3 + (fbm(12, 3, 93302) - 0.5) * 0.1
    board = (YY % 8 == 7) & (fbm(4, 2, 93303, aspect=(2, 0.5)) > 0.35)
    c.shade[board] -= 0.08
    specks(c, 93304, 0.02, 0.2)
    glow = np.zeros((S, S))
    for lx in (16, 48):
        glow = np.maximum(glow, np.exp(-np.hypot(wrapd(XX + 0.5, lx), (YY + 0.5 - 32) * 1.2) / 11))
    c.paint(glow + (BAYER - 0.5) * 0.4 > 0.42, "conc_warm")
    c.shade += glow * 0.32
    beam = (YY >= 27) & (YY < 37)
    c.paint(beam, "sec_steel")
    c.shade[beam] = (np.array([0.32, 0.8, 0.62, 0.58, 0.56, 0.54, 0.52, 0.48, 0.42, 0.22])[np.clip(YY - 27, 0, 9)]
                     + glow * 0.2)[beam]
    c.shade[(YY == 37) | (YY == 38)] -= np.where(YY == 37, 0.26, 0.1)[(YY == 37) | (YY == 38)]
    c.shade[(YY == 26)] -= 0.12
    for x in range(4, S, 16):
        stamp(c.shade, x, 30, BOLT_HEAD, BOLT_SHADOW)
    cond = (YY >= 22) & (YY < 25)
    c.paint(cond, "galv")
    c.shade[cond] = np.array([0.8, 0.55, 0.3])[np.clip(YY - 22, 0, 2)][cond]
    c.shade[YY == 25] -= 0.15
    for lx in (16, 48):
        base = rect(lx - 6, 27, 12, 3)
        c.paint(base, "chrome")
        c.shade[base] = np.where(YY == 27, 0.75, 0.45)[base]
        gd = np.hypot((XX + 0.5 - lx) / 5.5, (YY + 0.5 - 34) / 4.5)
        glass = gd < 1
        c.paint(glass, "lamp")
        c.shade[glass] = (0.74 + 0.26 * np.exp(-(gd / 0.5) ** 2))[glass]
        cage = (dilate(glass) & ~glass & (YY > 29)) | (glass & ((XX == lx) | (YY == 34)))
        c.paint(cage, "chrome")
        c.shade[cage] = np.where(glass, 0.5, 0.6)[cage]
        c.shade[(gd >= 1.15) & (gd < 1.45) & (YY > 34)] -= 0.18
    c.shade -= np.clip(fbm(3, 4, 93305) - 0.55, 0, 1) * 0.4
    return c.render(dither=0.5, grain=0.35, seed=93306)


def trim_bunker():
    """Concrete stair riser in olive paint, with a steel nosing and a white edge line."""
    r = rng(9340)
    c = Canvas("olive")
    c.shade = 0.5 + (fbm(4, 5, 93401) - 0.5) * 0.18 + (fbm(16, 2, 93402) - 0.5) * 0.06
    nose = YY < 5
    c.paint(nose, "sec_steel")
    c.shade[nose] = (np.array([0.86, 0.68, 0.6, 0.5, 0.26])[np.clip(YY, 0, 4)] + (white(93403) - 0.5) * 0.06)[nose]
    c.shade[YY == 5] -= 0.25
    c.shade[YY == 6] -= 0.08
    stencil(c, (YY >= 7) & (YY < 11), "stencil", 93404, 0.66, wear=0.8)
    chip_paint(c, ~nose & (YY >= 11), 93405, 0.82, np.where(YY < 16, 0.1, 0.0), under="conc_cool", rusty=False)
    scuffs(c, r, 14, 12, 34, 0.2)
    c.shade[nose & (YY < 2) & (white(93406) < 0.15)] -= 0.3
    c.shade -= np.clip((YY - 52) / 11, 0, 1) * 0.16 + np.clip(fbm(3, 4, 93407) - 0.55, 0, 1) * 0.4
    return c.render(dither=0.5, grain=0.35, seed=93408)


TEXTURES += [
    ("wall_blast", "Blast Wall", "wall", wall_blast),
    ("wall_olive", "Olive Painted Wall", "wall", wall_olive),
    ("wall_armory", "Armory Wall", "wall", wall_armory),
    ("wall_camo", "Camo Net", "wall", wall_camo),
    ("wall_sandbags", "Sandbags", "wall", wall_sandbags),
    ("wall_command", "Command Console", "wall", wall_command),
    ("door_blast", "Blast Door", "door", door_blast),
    ("door_hangar", "Hangar Door", "door", door_hangar),
    ("floor_rubber", "Rubber Mat", "floor", floor_rubber),
    ("floor_painted", "Painted Concrete Floor", "floor", floor_painted),
    ("floor_marked", "Floor Guide Line", "floor", floor_marked),
    ("floor_steel_deck", "Steel Deck", "floor", floor_steel_deck),
    ("ceil_bunker", "Bunker Lamp Ceiling", "ceiling", ceil_bunker),
    ("trim_bunker", "Bunker Step", "trim", trim_bunker),
]


# ---------------------------------------------------------------------------
# Sci-fi pack
# ---------------------------------------------------------------------------

PAL.update({
    "bulkhead":     ramp("1a1f26 262d36 343d48 434e5a 545f6c 66727e 78848e", 9),
    "white_panel":  ramp("586068 7a838b 9ca5ac b8c0c5 ccd2d6 dbe0e2", 8),
    "hex":          ramp("161e24 222d36 2f3d48 3e4f5c 4f6270 627683", 8),
    "glow_white":   ramp("5a6a74 86a0aa b0c8d0 d2e6ea eef8fa", 6),
    "glow_blue":    ramp("0c1a3a 13306a 1c4c9a 3a78c8 78b0ec bce0fc", 7),
    "frost":        ramp("1a3040 2a4a5c 40667a 5c8698 80a8b6 a8c8d2 cce2e8", 8),
    "space":        ramp("04060c 080c18 0e1424 161e34", 4),
    "planet":       ramp("0c1c2a 143448 1c5068 2a6e88 4c92a8 8cc0cc", 7),
    "deck_blue":    ramp("161b22 222a33 303a45 3f4b57 505d6a 63707c 76838e", 9),
})


def hex_cells(n=4):
    """Hexagonal cells on the torus: n x n centres, odd rows shifted half a cell.

    Returns (cell id, approximate distance in px to the cell's border)."""
    step = S / n
    cx = np.array([[(i + 0.5 + 0.5 * (j % 2)) * step for i in range(n)] for j in range(n)]).ravel()
    cy = np.array([[(j + 0.5) * step for _ in range(n)] for j in range(n)]).ravel()
    x, y = XX + 0.5, YY + 0.5
    d = np.stack([np.hypot(wrapd(x, a), wrapd(y, b)) for a, b in zip(cx, cy)])
    order = np.argsort(d, 0)
    ds = np.take_along_axis(d, order[:2], 0)
    return order[0], (ds[1] ** 2 - ds[0] ** 2) / (2 * step)


def wall_bulkhead():
    """Starship bulkhead: a frame rib with knee braces and lightening holes between hull panels."""
    r = rng(9410)
    c = Canvas("bulkhead")
    c.shade = 0.5 + (fbm(4, 4, 94101) - 0.5) * 0.1 + (white(94102) - 0.5) * 0.04
    seam = (YY == 31) | (YY == 63)
    c.shade += emboss(~seam, hi=0.12, lo=0.16)
    c.shade[seam] = 0.1
    for gy in (12, 50):
        c.shade[YY == gy] -= 0.2
        c.shade[YY == gy + 1] += 0.1
    pipe_h(c, "lab_rail", 40.5, 2.6)
    c.shade[(YY == 43) | (YY == 44)] -= 0.16
    pipe_h(c, "cable", 45.5, 1.5)
    c.shade[YY == 47] -= 0.14
    vent = (XX >= 40) & (XX < 56) & (YY >= 54) & (YY < 61) & ((XX - 40) % 3 == 0)
    c.shade[vent] = 0.1
    c.shade[shift(vent, 0, 1) & ~vent] += 0.08
    dy = np.minimum(YY + 0.5, S - YY - 0.5)
    rib = XX < 9 + np.clip(7 - dy, 0, 7)
    c.shade += emboss(rib, hi=0.0, lo=0.0, cast=0.32, cast_len=2) * ~rib
    c.paint(rib, "bulkhead")
    c.shade[rib] = (0.6 + (fbm(4, 3, 94103, aspect=(0.5, 4)) - 0.5) * 0.08)[rib]
    c.shade += emboss(rib, hi=0.22, lo=0.26) * rib
    for y0 in (17, 36):
        hole = chamfer_rect(2, y0, 5, 11, 2)
        c.paint(hole, "scifi_dark")
        c.shade[hole] = 0.12
        inset(c, hole, 0.1, 0.25)
    light = rect(3, 30, 3, 3)
    c.paint(light, "glow_amber")
    c.shade[light] = 0.92
    for y in (5, 56):
        stamp(c.shade, 4, y, SCREW_HEAD, SCREW_SHADOW)
    for x in (20, 36, 52):
        for y in (3, 27, 35, 59):
            stamp(c.shade, x, y, SCREW_HEAD, SCREW_SHADOW)
    c.shade -= np.clip(fbm(3, 4, 94104) - 0.6, 0, 1) * 0.3
    scratches(c, r, 6, 0.08)
    return c.render(dither=0.45, grain=0.15, seed=94105)


def wall_white_panel():
    """Clean white lab panels with rounded corners, a blue accent line and a status light."""
    r = rng(9420)
    c = Canvas("scifi_dark")
    c.shade = np.full((S, S), 0.3)
    pan = np.zeros((S, S), bool)
    for x0 in (0, 32):
        for y0 in (0, 32):
            pan |= chamfer_rect(x0 + 1, y0 + 1, 30, 30, 3)
    c.shade += emboss(pan, hi=0.0, lo=0.0, cast=0.18) * ~pan
    c.paint(pan, "white_panel")
    sh = 0.68 + (fbm(3, 4, 94201) - 0.5) * 0.07 - ((YY % 32) / 32 - 0.5) * 0.06 + (white(94202) - 0.5) * 0.02
    c.shade[pan] = sh[pan]
    c.shade += emboss(pan, hi=0.14, lo=0.2) * pan
    stripe = pan & (YY >= 44) & (YY < 47)
    c.paint(stripe, "glow_blue")
    c.shade[stripe] = np.array([0.6, 0.82, 0.55])[np.clip(YY - 44, 0, 2)][stripe]
    vent = (XX >= 40) & (XX < 56) & (YY >= 8) & (YY < 20) & ((YY - 8) % 3 == 0)
    c.paint(vent, "scifi_dark")
    c.shade[vent] = 0.3
    c.shade[shift(vent, 1, 0) & pan & ~vent] += 0.06
    led = rect(7, 7, 3, 2)
    c.paint(led, "glow_cyan")
    c.shade[led] = 0.92
    c.shade -= np.clip(fbm(3, 4, 94203) - 0.62, 0, 1) * 0.25
    scuffs(c, r, 5, 50, 62, 0.08)
    return c.render(dither=0.4, grain=0.12, seed=94204)


def wall_light_strip():
    """Dark panelling split by a tall light strip behind a ribbed diffuser."""
    r = rng(9430)
    c = Canvas("bulkhead")
    c.shade = 0.42 + (fbm(4, 4, 94301) - 0.5) * 0.1 + (white(94302) - 0.5) * 0.04
    seam = YY == 63
    c.shade += emboss(~seam, hi=0.12, lo=0.16)
    c.shade[seam] = 0.08
    c.shade[YY == 31] -= 0.18
    c.shade[YY == 32] += 0.08
    spill = np.exp(-np.maximum(np.abs(XX + 0.5 - 32) - 7, 0) / 6.0)
    c.paint(spill + (BAYER - 0.5) * 0.5 > 0.6, "scifi_light")
    c.shade += spill * 0.22
    house = (XX >= 25) & (XX < 39)
    c.paint(house, "scifi_dark")
    c.shade[house] = np.array([0.85, 0.6, 0.4, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.45, 0.3, 0.15])[np.clip(XX - 25, 0, 13)][house]
    strip = (XX >= 28) & (XX < 36)
    c.paint(strip, "glow_white")
    c.shade[strip] = (0.78 + 0.22 * np.exp(-((XX + 0.5 - 32) / 2.2) ** 2) - np.where(YY % 4 == 3, 0.12, 0.0))[strip]
    for x0 in (4, 44):
        for y in (4, 27, 36, 59):
            stamp(c.shade, x0 + (8 if x0 == 4 else 6), y, SCREW_HEAD, SCREW_SHADOW)
    lab = bars(r, 52, 44, 58, h=1, wmin=2, wmax=4) | bars(r, 54, 44, 54, h=1, wmin=2, wmax=3)
    c.paint(lab, "scifi_light")
    c.shade[lab] = 0.7
    c.shade -= np.clip(fbm(3, 4, 94303) - 0.6, 0, 1) * 0.3 * ~strip
    return c.render(dither=0.45, grain=0.15, seed=94304)


def wall_hex():
    """Raised hexagonal plates; a few hold small lights, a few are vented."""
    r = rng(9440)
    c = Canvas("hex")
    cid, edge = hex_cells(4)
    n = 16
    tone = r.normal(0, 0.045, n)
    kind = np.array([0, 2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 2, 1, 0, 0, 0])
    joint = edge < 1.0
    face = ~joint
    plate = edge > 3.0
    c.shade = 0.52 + tone[cid] + (fbm(4, 3, 94401) - 0.5) * 0.08 + (white(94402) - 0.5) * 0.03
    c.shade += emboss(face, hi=0.2, lo=0.26, cast=0.2)
    c.shade += emboss(plate, hi=0.08, lo=0.1) * face
    c.paint(joint, "scifi_dark")
    c.shade[joint] = 0.12
    core = (kind[cid] == 1) & (edge > 5.0)
    c.paint(core, "glow_cyan")
    c.shade[core] = (0.6 + np.clip(edge - 5.0, 0, 3) * 0.12)[core]
    c.shade[(kind[cid] == 1) & (edge > 4.2) & ~core] -= 0.12
    vent = (kind[cid] == 2) & (edge > 4.0) & (YY % 2 == 0)
    c.shade[vent] = 0.14
    for k in np.nonzero(kind == 0)[0][::3]:
        ys, xs = np.nonzero((cid == k) & (edge > 6.0))
        if len(xs):
            stamp(c.shade, int(xs.mean()) - 1, int(ys.mean()) - 1, SCREW_HEAD, SCREW_SHADOW)
    c.shade -= np.clip(fbm(3, 4, 94403) - 0.6, 0, 1) * 0.3
    scratches(c, r, 6, 0.08, mask=face)
    return c.render(dither=0.45, grain=0.15, seed=94404)


def wall_reactor():
    """Reactor wall: a heavy port onto a glowing core, ringed with hazard marks and bolts."""
    r = rng(9450)
    c = Canvas("bulkhead")
    c.shade = 0.45 + (fbm(4, 4, 94501) - 0.5) * 0.1 + (white(94502) - 0.5) * 0.04
    seam = (XX == 0) | (YY == 0)
    c.shade += emboss(~seam, hi=0.12, lo=0.16)
    c.shade[seam] = 0.08
    house = (XX >= 28) & (XX < 37)
    c.paint(house, "scifi_dark")
    c.shade[house] = np.array([0.7, 0.45, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.15])[np.clip(XX - 28, 0, 8)][house]
    tube = (XX >= 31) & (XX < 34)
    c.paint(tube, "glow_cyan")
    c.shade[tube] = (np.where(XX == 32, 0.95, 0.65) - np.where(YY % 8 == 0, 0.15, 0.0))[tube]
    ox, oy = XX + 0.5 - 32, YY + 0.5 - 32
    d = np.hypot(ox, oy)
    port = d < 25
    c.shade += emboss(port, hi=0.0, lo=0.0, cast=0.35, cast_len=2) * ~port
    ring = port & (d >= 17)
    c.paint(ring, "sec_steel")
    c.shade[ring] = (0.55 - (ox + oy) / 70 + (fbm(6, 2, 94503) - 0.5) * 0.06)[ring]
    c.shade[port & (d >= 23.8)] += np.where((ox + oy) < 0, 0.2, -0.2)[port & (d >= 23.8)]
    ang = np.arctan2(oy, ox)
    hz = (d >= 18) & (d < 20.5)
    seg = (np.floor((ang + np.pi) / (2 * np.pi / 20)).astype(int) % 2) == 0
    c.paint(hz & seg, "hz_yellow")
    c.paint(hz & ~seg, "hz_black")
    c.shade[hz] = 0.62
    for k in range(12):
        a = k * 2 * np.pi / 12 + 0.26
        stamp(c.shade, int(round(32 + math.cos(a) * 22)) - 2, int(round(32 + math.sin(a) * 22)) - 2, BOLT_HEAD, BOLT_SHADOW)
    bez = (d >= 14.5) & (d < 17)
    c.paint(bez, "chrome")
    c.shade[bez] = (0.6 - (ox + oy) / 30)[bez]
    win = d < 14.5
    c.paint(win, "glow_cyan")
    swirl = np.sin(d * 1.3 - 3 * fbm(2, 3, 94504) * 2 * np.pi + ang * 2) * 0.5 + 0.5
    core = 0.32 + 0.66 * np.exp(-(d / 6.5) ** 2) + swirl * 0.14
    core = np.where(np.abs(ox + oy + 10) < 1.2, core + 0.18, core)
    c.shade[win] = core[win]
    c.shade[win & (d >= 13.5)] -= 0.2
    return c.render(dither=0.45, grain=0.15, seed=94505)


def wall_cryo():
    """Cryo pod in white panelling: frosted glass, a cold shape inside, a control strip."""
    r = rng(9460)
    c = Canvas("white_panel")
    c.shade = 0.64 + (fbm(3, 4, 94601) - 0.5) * 0.07 + (white(94602) - 0.5) * 0.02
    seam = (XX == 0) | (YY == 0)
    c.shade += emboss(~seam, hi=0.1, lo=0.14)
    c.paint(seam, "scifi_dark")
    c.shade[seam] = 0.3
    segd = np.hypot(XX + 0.5 - 30, np.clip(YY + 0.5, 17, 47) - (YY + 0.5))
    pod = segd < 15.5
    glass = segd < 12.5
    cold = np.exp(-np.maximum(segd - 15.5, 0) / 4.0)
    c.paint(~pod & (cold + (BAYER - 0.5) * 0.5 > 0.62), "frost")
    c.shade += cold * 0.1 * ~pod
    c.shade += emboss(pod, hi=0.0, lo=0.0, cast=0.32, cast_len=2) * ~pod
    rim = pod & ~glass
    c.paint(rim, "lab_rail")
    c.shade[rim] = (0.55 - (XX + 0.5 - 30) / 40 - np.clip(segd - 14, 0, 2) * 0.1 + np.where(segd < 13.5, -0.15, 0.0))[rim]
    c.paint(glass, "frost")
    figure = Pen().ellipse(26, 11, 34, 21).poly([(22, 26), (25, 23), (35, 23), (38, 26), (37, 62), (23, 62)]).mask()
    edge_frost = (segd / 12.5) ** 3
    g = 0.5 + edge_frost * 0.4 + (fbm(8, 3, 94603) - 0.5) * 0.12 + np.clip(YY - 44, 0, 20) / 20 * 0.2
    g = np.where(figure, g - 0.26 * (1 - edge_frost), g)
    g = np.where(np.abs(XX - YY * 0.4 - 12) < 1.0, g + 0.15, g)
    flakes = white(94604) < 0.06 * edge_frost
    g = np.where(flakes, g + 0.3, g)
    c.shade[glass] = g[glass]
    pan = rect(50, 24, 9, 18)
    c.paint(pan, "scifi_dark")
    c.shade[pan] = 0.3
    c.shade += emboss(pan, hi=0.15, lo=0.2, cast=0.25) * dilate(pan)
    for k in range(3):
        led = rect(52, 26 + k * 4, 2, 2)
        c.paint(led, "glow_blue")
        c.shade[led] = 0.95 if k != 2 else 0.4
    bar = rect(52, 38, 5, 2)
    c.paint(bar, "glow_cyan")
    c.shade[bar] = 0.8
    c.shade -= np.clip(fbm(3, 4, 94605) - 0.62, 0, 1) * 0.25
    return c.render(dither=0.4, grain=0.15, seed=94606)


def door_airlock():
    """Airlock door: heavy frame with a red lamp, porthole, side clamps and hazard chevrons."""
    r = rng(9470)
    c = Canvas("scifi_light")
    c.shade = 0.58 + (fbm(3, 4, 94701) - 0.5) * 0.1 + (white(94702) - 0.5) * 0.04
    gap = (XX == 63) | (YY == 63)
    frame = ((XX < 5) | (XX >= 59) | (YY < 5) | (YY >= 59)) & ~gap
    c.paint(frame, "bulkhead")
    c.shade[frame] = 0.5
    c.shade += emboss(frame, hi=0.2, lo=0.24, cast=0.32, cast_len=2)
    lamp = rect(26, 1, 12, 3)
    c.paint(lamp, "led_red")
    c.shade[lamp] = np.where(YY == 1, 1.0, 0.8)[lamp]
    leaf = ~frame & ~gap
    band = leaf & (YY >= 38) & (YY < 48)
    sign = np.where(XX < 32, 1, -1)
    stripe = ((XX + sign * YY) % 16) < 8
    w = fbm(6, 4, 94703) + (white(94704) - 0.5) * 0.3
    paint = band & (w < 0.82)
    c.paint(paint & stripe, "hz_yellow")
    c.paint(paint & ~stripe, "hz_black")
    c.shade[paint] = 0.62
    inset(c, band, 0.2, 0.0)
    for gy in (34, 51, 55):
        c.shade[leaf & (YY == gy)] = 0.3
        c.shade[leaf & (YY == gy + 1)] += 0.12
    for x0 in (5, 55):
        cl = rect(x0, 18, 4, 14)
        c.paint(cl, "chrome")
        c.shade[cl] = (cyl((XX - x0 - 1.5) / 2.2) * 0.8)[cl]
        c.shade += emboss(cl, hi=0.0, lo=0.0, cast=0.3) * ~cl
    ox, oy = XX + 0.5 - 32, YY + 0.5 - 19
    d = np.hypot(ox, oy)
    ring = (d >= 7) & (d < 10)
    c.shade += emboss(d < 10, hi=0.0, lo=0.0, cast=0.3, cast_len=2) * (d >= 10)
    c.paint(ring, "bulkhead")
    c.shade[ring] = (0.6 - (ox + oy) / 24)[ring]
    for k in range(8):
        a = k * np.pi / 4 + np.pi / 8
        c.shade[int(19 + math.sin(a) * 8.5 - 0.5) % S, int(32 + math.cos(a) * 8.5 - 0.5) % S] = 0.95
    glass = d < 7
    c.paint(glass, "glass")
    c.shade[glass] = (0.35 + np.where(np.abs(ox + oy + 3) < 1.3, 0.35, 0.0) + np.where(np.abs(ox + oy - 2) < 0.6, 0.2, 0.0)
                      - np.clip(d - 5.5, 0, 2) * 0.12)[glass]
    c.paint(gap, "scifi_dark")
    c.shade[gap] = 0.04
    st = rain_streaks(r, 5, 94705, ys=(48,), lmin=4, lmax=10, wmax=1)
    c.shade -= st * 0.12 * leaf + np.clip(fbm(3, 4, 94706) - 0.6, 0, 1) * 0.3
    scratches(c, r, 6, 0.08, mask=leaf)
    return c.render(dither=0.45, grain=0.15, seed=94707)


def door_observation():
    """Observation deck door: a tall window onto stars and the rim of a planet."""
    r = rng(9480)
    c = Canvas("white_panel")
    c.shade = 0.64 + (fbm(3, 4, 94801) - 0.5) * 0.07 + (white(94802) - 0.5) * 0.02
    gap = (XX == 63) | (YY == 63)
    frame = ((XX < 4) | (XX >= 60) | (YY < 4) | (YY >= 60)) & ~gap
    c.paint(frame, "scifi_dark")
    c.shade[frame] = 0.5
    c.shade += emboss(frame, hi=0.2, lo=0.24, cast=0.3, cast_len=2)
    win = chamfer_rect(12, 8, 40, 36, 5)
    wfr = chamfer_rect(10, 6, 44, 40, 6) & ~win
    c.paint(wfr, "scifi_dark")
    c.shade[wfr] = 0.45
    c.shade += emboss(wfr, hi=0.2, lo=0.24, cast=0.0) * wfr
    c.paint(win, "space")
    sky = 0.35 + (fbm(3, 3, 94803) - 0.5) * 0.3
    stars = white(94804) < 0.035
    big = [(18, 13), (40, 12), (24, 30), (47, 22)]
    pd = np.hypot(XX + 0.5 - 50, YY + 0.5 - 56)
    planet = (pd < 24) & win
    atmo = (pd >= 24) & (pd < 25.6) & win
    c.shade[win] = sky[win]
    st = win & stars & ~planet & ~atmo
    c.paint(st, "glow_white")
    c.shade[st] = (0.35 + white(94805) * 0.6)[st]
    for sx, sy in big:
        cr = (rect(sx - 1, sy, 3, 1) | rect(sx, sy - 1, 1, 3)) & win
        c.paint(cr, "glow_white")
        c.shade[cr] = 0.6
        c.shade[sy, sx] = 1.0
    c.paint(planet, "planet")
    lit = np.clip(-((XX + 0.5 - 50) + (YY + 0.5 - 56)) / (24 * 1.2) + 0.2, 0, 1)
    bands = np.sin((YY + 0.5 - 56) * 0.7 + 3 * fbm(3, 3, 94806)) * 0.06
    c.shade[planet] = (0.15 + lit * 0.75 + bands)[planet]
    c.paint(atmo, "glow_cyan")
    c.shade[atmo] = (0.3 + lit * 0.6)[atmo]
    c.shade[win & (np.abs(XX - YY * 0.6 - 20) < 1.0)] += 0.08
    inset(c, win, 0.2, 0.0)
    strip = rect(12, 49, 40, 2)
    c.paint(strip, "glow_blue")
    c.shade[strip] = np.where(YY == 49, 0.85, 0.6)[strip]
    pad = rect(52, 49, 5, 7)
    c.paint(pad, "scifi_dark")
    c.shade[pad] = 0.35
    c.shade += emboss(pad, hi=0.15, lo=0.2, cast=0.2) * dilate(pad)
    c.paint(rect(53, 50, 3, 1), "glow_cyan")
    c.shade[50, 53:56] = 0.9
    c.paint(gap, "scifi_dark")
    c.shade[gap] = 0.04
    scuffs(c, r, 6, 53, 59, 0.1)
    return c.render(dither=0.4, grain=0.12, seed=94807)


def floor_glow_grid():
    """Dark floor tiles framed by a glowing cyan grid."""
    r = rng(9490)
    c = Canvas("scifi_floor")
    ux, uy = XX % 16, YY % 16
    line = (ux == 0) | (uy == 0)
    halo = ((ux == 1) | (ux == 15) | (uy == 1) | (uy == 15)) & ~line
    tile = ~line & ~halo
    c.shade = 0.4 + (fbm(3, 4, 94901) - 0.5) * 0.1 + (white(94902) - 0.5) * 0.04
    c.shade += emboss(tile, hi=0.12, lo=0.14) * tile
    dl = np.minimum(np.minimum(ux, 16 - ux), np.minimum(uy, 16 - uy))
    c.shade += np.exp(-dl / 2.5) * 0.2 * tile
    for cx in (8, 40):
        for cy in (8, 40):
            c.shade[cy - 1:cy + 1, cx - 1:cx + 1] += 0.1
    c.paint(line | halo, "glow_cyan")
    dim = (YY // 16 == 2) & (XX // 16 == 1)
    c.shade[line] = np.where(dim, 0.6, 0.9)[line]
    c.shade[(ux == 0) & (uy == 0)] = 1.0
    c.shade[halo] = np.where(dim, 0.3, 0.42)[halo]
    scratches(c, r, 10, 0.08, mask=tile)
    c.shade -= np.clip(fbm(3, 4, 94903) - 0.6, 0, 1) * 0.3 * tile
    return c.render(dither=0.45, grain=0.15, seed=94904)


def floor_lab():
    """Large white lab floor tiles with fine seams, reflections and a few scuffs."""
    r = rng(9500)
    c = Canvas("white_panel")
    ux, uy = XX % 32, YY % 32
    seam = (ux == 0) | (uy == 0)
    tid = (YY // 32) * 2 + XX // 32
    tone = r.normal(0, 0.025, 4)
    c.shade = 0.62 + tone[tid] + (fbm(3, 4, 95001) - 0.5) * 0.08 + (fbm(12, 2, 95002) - 0.5) * 0.03
    c.shade += np.exp(-(wrapd(XX + 0.5, 20) ** 2 + wrapd(YY + 0.5, 44) ** 2 * 0.3) / 90) * 0.05
    c.shade += emboss(~seam, hi=0.08, lo=0.1)
    c.paint(seam, "lab_seam")
    c.shade[seam] = 0.5
    for y0 in (10, 15):
        trk = (np.abs(YY + 0.5 - y0 - 1.5 * np.sin(2 * np.pi * XX / S)) < 0.6) & (fbm(4, 2, 95003 + y0) > 0.45)
        c.shade[trk & ~seam] -= 0.08
    for _ in range(9):
        m = crack(r, r.integers(0, S), r.integers(0, S), r.integers(2, 5), r.uniform(0, 6.28), wiggle=0.3, branch=0.0)
        c.shade[m & ~seam] -= 0.22
    c.shade -= np.clip(fbm(3, 4, 95004) - 0.6, 0, 1) * 0.25
    return c.render(dither=0.4, grain=0.15, seed=95005)


def floor_deck():
    """Deck plating: grooved anti-slip plates laid crosswise, bolted at the corners."""
    r = rng(9510)
    c = Canvas("deck_blue")
    ux, uy = XX % 32, YY % 32
    seam = (ux < 2) | (uy < 2)
    pid = (YY // 32) * 2 + XX // 32
    tone = r.normal(0, 0.04, 4)
    turn = ((XX // 32 + YY // 32) % 2) == 1
    along = np.where(turn, uy, ux)
    across = np.where(turn, ux, uy)
    field = (across >= 7) & (across < 27) & (along >= 6) & (along < 28)
    ribs = field & (along % 4 < 2)
    c.shade = 0.5 + tone[pid] + (fbm(4, 4, 95101) - 0.5) * 0.1 + (white(95102) - 0.5) * 0.04
    c.shade += emboss(~seam, hi=0.16, lo=0.2)
    c.shade[seam] = 0.1
    c.shade[seam & ((ux == 1) | (uy == 1))] = 0.2
    c.shade[field] -= 0.08
    c.shade[ribs] += 0.12
    c.shade += emboss(ribs, hi=0.16, lo=0.18, cast=0.14) * field
    for ox in (0, 32):
        for oy in (0, 32):
            for bx, by in ((3, 3), (27, 3), (3, 27), (27, 27)):
                stamp(c.shade, ox + bx, oy + by, BOLT_HEAD, BOLT_SHADOW)
    scratches(c, r, 12, 0.1, mask=~seam)
    c.shade -= np.clip(fbm(3, 4, 95103) - 0.55, 0, 1) * 0.35
    return c.render(dither=0.45, grain=0.2, seed=95104)


def ceil_light_panel():
    """Ceiling of square light panels with prismatic diffusers in a dark grid."""
    r = rng(9520)
    c = Canvas("scifi_dark")
    ux, uy = XX % 32, YY % 32
    grid = (ux < 4) | (uy < 4)
    c.shade = 0.45 + (fbm(3, 4, 95201) - 0.5) * 0.08
    c.shade[grid] = np.where((ux == 3) | (uy == 3), 0.75, np.where((ux == 0) | (uy == 0), 0.25, 0.42))[grid]
    pan = ~grid
    pid = (YY // 32) * 2 + XX // 32
    dimmer = np.array([0.0, 0.0, -0.12, 0.0])
    c.paint(pan, "glow_white")
    lx, ly = ux - 17.5, uy - 17.5
    g = 0.7 + 0.26 * np.exp(-(lx ** 2 + ly ** 2) / 120) + dimmer[pid] + np.where((ux + uy) % 2 == 0, 0.03, -0.03)
    g -= np.clip(1 - np.minimum(ux - 4, uy - 4) / 3, 0, 1) * 0.15
    c.shade[pan] = g[pan]
    for x in (1, 33):
        for y in (1, 33):
            stamp(c.shade, x, y, SCREW_HEAD, SCREW_SHADOW)
    bugs = pan & (white(95202) < 0.006)
    c.shade[bugs] -= 0.35
    return c.render(dither=0.4, grain=0.1, seed=95203)


def trim_scifi():
    """Sci-fi stair riser: a metal nosing, a cyan light line and vented dark plating."""
    r = rng(9530)
    c = Canvas("scifi_dark")
    c.shade = 0.45 + (fbm(4, 4, 95301) - 0.5) * 0.08 + (white(95302) - 0.5) * 0.04
    nose = YY < 6
    c.paint(nose, "scifi_light")
    c.shade[nose] = np.array([0.9, 0.74, 0.66, 0.6, 0.5, 0.25])[np.clip(YY, 0, 5)][nose]
    glow = (YY >= 7) & (YY < 9)
    halo = (YY == 6) | (YY == 9)
    c.paint(glow | halo, "glow_cyan")
    c.shade[glow] = 0.95
    c.shade[halo] = 0.45
    c.shade[YY == 10] += 0.12
    vent = (YY >= 18) & (YY < 46) & (XX % 8 >= 3) & (XX % 8 < 5)
    c.shade[vent] = 0.1
    c.shade[shift(vent, 0, 1) & ~vent & (YY >= 18) & (YY < 46)] += 0.1
    c.shade[(YY == 46) & (XX % 8 >= 3) & (XX % 8 < 6)] += 0.08
    c.shade[XX == 31] -= 0.15
    c.shade[XX == 32] += 0.06
    for x in (6, 38):
        for y in (13, 52):
            stamp(c.shade, x, y, SCREW_HEAD, SCREW_SHADOW)
    scuffs(c, r, 8, 10, 24, 0.1)
    c.shade -= np.clip((YY - 54) / 9, 0, 1) * 0.1 + np.clip(fbm(3, 4, 95303) - 0.6, 0, 1) * 0.3
    return c.render(dither=0.45, grain=0.15, seed=95304)


TEXTURES += [
    ("wall_bulkhead", "Bulkhead Panels", "wall", wall_bulkhead),
    ("wall_white_panel", "White Lab Panel", "wall", wall_white_panel),
    ("wall_light_strip", "Light Strip Panel", "wall", wall_light_strip),
    ("wall_hex", "Hex Panels", "wall", wall_hex),
    ("wall_reactor", "Reactor Core", "wall", wall_reactor),
    ("wall_cryo", "Cryo Pod", "wall", wall_cryo),
    ("door_airlock", "Airlock Door", "door", door_airlock),
    ("door_observation", "Observation Door", "door", door_observation),
    ("floor_glow_grid", "Glowing Floor Grid", "floor", floor_glow_grid),
    ("floor_lab", "White Lab Floor", "floor", floor_lab),
    ("floor_deck", "Deck Plating", "floor", floor_deck),
    ("ceil_light_panel", "Light Panel Ceiling", "ceiling", ceil_light_panel),
    ("trim_scifi", "Sci-Fi Step", "trim", trim_scifi),
]


# ---------------------------------------------------------------------------
# Horror pack
# ---------------------------------------------------------------------------

PAL.update({
    "wallpaper":    ramp("3c3a2a 55523a 6e6a4a 87825c 9c966c aca57a", 8),
    "wp_motif":     ramp("2e1e1a 46302a 5e423a 74544a 86634f", 6),
    "mold_black":   ramp("0e100c 161a12 20261a 2c3322 3a4230", 5),
    "mold_green":   ramp("27301a 384624 4c5c2e 61723a 75864a", 5),
    "blood":        ramp("1c0505 32090a 4c0e0e 66140f 7e1d15 922a1e", 7),
    "blood_dry":    ramp("241310 361a14 4a241a 5c3022 6c3c2a", 5),
    "pad":          ramp("4e4c40 6c6a5a 8a8774 a4a08a b6b19a c2bda6", 8),
    "rot_wood":     ramp("150d08 23160d 342215 47301c 5a3e25 6a4b2e 785636", 8),
    "lino":         ramp("3a3a30 524f42 6a6656 7e7a68 908b78 9e9986", 8),
    "tile_black":   ramp("121314 1b1d1f 26282b 323538 3f4246 4c5054", 7),
})


def ragged(r, cx, cy, rx, ry, n=16, jag=0.3):
    """Irregular torn outline around (cx, cy), as a wrapping mask."""
    pts = []
    for k in range(n):
        a = 2 * math.pi * k / n + r.uniform(-0.15, 0.15)
        f = 1 + r.uniform(-jag, jag)
        pts.append((cx + math.cos(a) * rx * f, cy + math.sin(a) * ry * f))
    return Pen().poly(pts).mask()


def handprint(cx, cy):
    """A smeared hand print, fingers up: palm, four fingers and a thumb."""
    p = Pen().ellipse(cx - 3.4, cy - 3, cx + 3.4, cy + 4)
    for fx, ln in ((-2.6, 5), (-0.9, 6.5), (0.9, 6.2), (2.6, 4.6)):
        p.line([(cx + fx, cy - 2), (cx + fx * 1.25, cy - 2 - ln)], width=2)
    p.line([(cx - 3, cy + 1), (cx - 6.5, cy - 2.5)], width=2)
    return p.mask()


def wall_wallpaper():
    """Faded patterned wallpaper peeling away from damp plaster."""
    r = rng(9610)
    c = Canvas("wallpaper")
    c.shade = 0.62 + (fbm(4, 4, 96101) - 0.5) * 0.12 + (fbm(16, 2, 96102) - 0.5) * 0.04
    sx, sy = XX % 16, YY % 16
    motif = (sx == 0) | (sx == 2)
    for fy in (4, 12):
        dx, dy = sx + 0.5 - 8.5, sy + 0.5 - fy - 0.5
        if fy == 4:
            petals = np.zeros((S, S), bool)
            for px, py in ((1.7, 0), (-1.7, 0), (0, 1.7), (0, -1.7)):
                petals |= np.hypot(dx - px, dy - py) < 1.25
            motif |= petals
        else:
            motif |= (np.abs(dx) + np.abs(dy)) < 1.6
    c.paint(motif, "wp_motif")
    c.shade[motif] = (0.6 + (fbm(8, 2, 96103) - 0.5) * 0.16)[motif]
    # damp coming down from above: brown tide line and fading
    damp = fbm(3, 4, 96104)
    c.shade -= np.clip(damp - 0.5, 0, 1) * 0.45
    c.shade[tide_ring(damp > 0.68) & (white(96105) > 0.2)] -= 0.14
    # torn-away paper showing the plaster
    torn = ragged(r, 24, 38, 10, 19, 22, 0.32) | ragged(r, 50, 6, 4, 7, 12, 0.4)
    c.paint(torn, "plaster_dmg")
    c.shade[torn] = (0.42 + (fbm(6, 3, 96106) - 0.5) * 0.2 + (white(96107) - 0.5) * 0.08)[torn]
    glue = torn & (fbm(12, 2, 96108) > 0.62)
    c.paint(glue, "hosp_stain")
    c.shade += emboss(~torn, hi=0.0, lo=0.0, cast=0.28, cast_len=2) * torn
    edge = ~torn & dilate(torn) & (white(96109) < 0.6)
    c.paint(edge, "paper")
    c.shade[edge] = 0.7
    for _ in range(3):
        a = r.uniform(0, 6.28)
        draw_crack(c, crack(r, 24 + math.cos(a) * 6, 38 + math.sin(a) * 12, r.integers(6, 12), a) & torn, 0.25, 0.05)
    spores = (white(96110) < 0.06) & (fbm(4, 3, 96111) > 0.62)
    c.paint(spores, "mold_black")
    c.shade[spores] = 0.4
    st = rain_streaks(r, 6, 96112, lmin=10, lmax=26, wmax=2)
    c.shade -= st * 0.16
    return c.render(dither=0.5, grain=0.3, seed=96113)


def wall_mold():
    """Damp plaster blooming with black and green mould, blistered and cracked."""
    r = rng(9620)
    c = Canvas("hosp_plaster")
    c.shade = 0.6 + (fbm(4, 4, 96201) - 0.5) * 0.16 + (fbm(16, 2, 96202) - 0.5) * 0.06
    damp = fbm(2, 4, 96203)
    wet = damp > 0.52
    c.paint(wet, "hosp_stain")
    c.shade -= np.clip(damp - 0.45, 0, 1) * 0.35
    c.shade[tide_ring(wet) & (white(96204) > 0.2)] -= 0.15
    c.shade[tide_ring(damp > 0.7) & (white(96205) > 0.3)] -= 0.1
    col = fbm(4, 4, 96206) * 0.55 + fbm(16, 2, 96207) * 0.45 + (white(96208) - 0.5) * 0.18 + (damp - 0.5) * 0.6
    black = col > 0.72
    green = (col > 0.64) & ~black
    spores = (white(96209) < 0.16) & (col > 0.54) & ~black & ~green
    c.paint(green | spores, "mold_green")
    c.paint(black, "mold_black")
    c.shade[black] = (0.5 + (fbm(12, 2, 96210) - 0.5) * 0.5)[black]
    c.shade[green] = (0.5 + (white(96211) - 0.5) * 0.4)[green]
    c.shade[spores] = 0.45
    for _ in range(6):
        bx, by = r.uniform(0, S), r.uniform(0, S)
        bump = np.exp(-(wrapd(XX + 0.5, bx) ** 2 + wrapd(YY + 0.5, by) ** 2) / r.uniform(3, 7))
        c.shade += relief(bump, 1.4)
    for _ in range(3):
        draw_crack(c, crack(r, r.integers(0, S), r.integers(0, S), r.integers(10, 20), r.uniform(0, 6.28)), 0.26, 0.06)
    st = rain_streaks(r, 7, 96212, lmin=10, lmax=28, wmax=3)
    c.shade -= st * 0.18
    return c.render(dither=0.5, grain=0.35, seed=96213)


def wall_tile_blood():
    """White wall tiles with dragged bloody finger marks, splatter and drips in the grout."""
    r = rng(9630)
    c = Canvas("grout")
    bid, face, ux, uy = brick_layout(bw=16, bh=8, mortar=1, stagger=8)
    tone = r.normal(0, 0.03, int(bid.max()) + 1)
    c.paint(face, "tile_white")
    c.shade = np.where(face, 0.66 + tone[bid], 0.42) + (fbm(6, 3, 96301) - 0.5) * 0.08
    c.shade += emboss(face, hi=0.12, lo=0.14, cast=0.12)
    c.shade[face & (ux == 1) & (uy == 1)] += 0.14
    g = fbm(3, 5, 96302)
    c.shade -= np.clip(g - 0.5, 0, 1) * 0.4
    c.shade[~face] -= (np.clip(g - 0.35, 0, 1) * 0.3)[~face]
    for t in r.choice(int(bid.max()) + 1, 3, replace=False):
        ys, xs = np.nonzero(bid == t)
        draw_crack(c, crack(r, xs.mean(), ys.mean(), 7, r.uniform(0, 6.28), wiggle=0.5, branch=0.3) & (bid == t) & face, 0.3, 0.05)
    drag = Pen()
    for k in range(4):
        drag.line([(15 + k * 3, 13 + k * 0.6), (20 + k * 3.2, 30), (24 + k * 3.4, 44 + k * 0.5)], width=2)
    drag.ellipse(14, 9, 25, 16)
    blood = drag.mask()
    spl = np.zeros((S, S), bool)
    for _ in range(18):
        a, dd = r.uniform(-0.6, 1.2), r.uniform(2, 12)
        spl |= disc(48 + math.cos(a) * dd, 20 + math.sin(a) * dd, r.uniform(0.6, 1.5))
    st = np.zeros((S, S))
    for x0, y0 in ((15, 16), (19, 17), (25, 46), (31, 46), (47, 23), (52, 24)):
        streak(st, r, x0, y0, r.integers(8, 20), width=1, strength=1.0, wander=0.04)
    drips = st > 0.25
    allb = blood | spl | drips
    c.paint(allb & face, "blood")
    c.paint(allb & ~face, "blood_dry")
    thick = fbm(8, 2, 96303)
    c.shade[allb] = (0.45 + (thick - 0.5) * 0.4)[allb]
    c.shade[allb & ~erode(allb)] -= 0.1
    seep = ~face & ~allb & dilate(dilate(blood)) & (YY > 10)
    c.paint(seep, "blood_dry")
    c.shade[seep] = 0.4
    return c.render(dither=0.45, grain=0.25, seed=96304)


def wall_lath():
    """Plaster knocked through to the wooden lath strips behind, cracked all round."""
    r = rng(9640)
    c = Canvas("plaster_dmg")
    c.shade = 0.58 + (fbm(4, 4, 96401) - 0.5) * 0.2 + (fbm(16, 2, 96402) - 0.5) * 0.06
    hole = ragged(r, 30, 34, 19, 16, 20, 0.28)
    lath = hole & ((YY - 2) % 7 < 5)
    gap = hole & ~lath
    keys = gap & (fbm(8, 2, 96403) > 0.55)
    c.paint(gap, "void")
    c.shade[gap] = 0.12
    c.paint(keys, "plaster_core")
    c.shade[keys] = (0.4 + (white(96404) - 0.5) * 0.2)[keys]
    c.paint(lath, "wood_grey")
    ly = (YY - 2) % 7
    c.shade[lath] = (np.array([0.72, 0.6, 0.55, 0.5, 0.32])[np.clip(ly, 0, 4)]
                     + (fbm(16, 2, 96405, aspect=(0.25, 4)) - 0.5) * 0.2)[lath]
    for row in range(10):
        jx = int(r.integers(0, S))
        sel = lath & ((YY - 2) // 7 == row)
        c.shade[sel & (XX == jx)] = 0.1
        c.paint(sel & (XX == (jx + 2) % S) & (ly == 2), "rust")
    c.shade += emboss(~hole, hi=0.0, lo=0.0, cast=0.38, cast_len=2) * hole
    rim = ~hole & dilate(hole)
    rim2 = ~hole & ~rim & dilate(rim) & (white(96406) < 0.6)
    c.paint(rim | rim2, "plaster_core")
    c.shade[rim] = 0.82
    c.shade[rim2] = 0.6
    for _ in range(7):
        a = r.uniform(0, 6.28)
        x, y = 30 + math.cos(a) * 18, 34 + math.sin(a) * 15
        draw_crack(c, crack(r, x, y, r.integers(8, 20), a, wiggle=0.45) & ~dilate(hole), 0.28, 0.07)
    st = rain_streaks(r, 6, 96407, lmin=10, lmax=26, wmax=3)
    c.shade -= st * 0.16 * ~hole + np.clip(fbm(3, 4, 96408) - 0.55, 0, 1) * 0.4
    return c.render(dither=0.5, grain=0.35, seed=96409)


def wall_padded():
    """Padded cell: stained quilted cushions, stitched seams, buttons, claw marks and a tear."""
    r = rng(9650)
    c = Canvas("pad")
    ux, uy = XX % 16, YY % 16
    lx, ly = (ux - 7.5) / 8, (uy - 7.5) / 8
    dome = (1 - lx ** 2) * (1 - ly ** 2)
    c.shade = 0.42 + dome * 0.3 + relief(dome, 3.0) + (fbm(8, 3, 96501) - 0.5) * 0.08
    seam = (ux == 15) | (uy == 15)
    c.shade[seam] = 0.22
    stitch = ((ux == 1) & (uy % 3 == 0)) | ((uy == 1) & (ux % 3 == 0)) | ((ux == 13) & (uy % 3 == 1)) | ((uy == 13) & (ux % 3 == 1))
    c.shade[stitch & ~seam] -= 0.1
    btn = np.hypot((XX - 7) % 16 - 8, (YY - 7) % 16 - 8) < 1.6
    c.paint(btn, "rot_wood")
    c.shade[btn] = 0.5
    c.shade[shift(btn, 1, 1) & ~btn] -= 0.1
    stain = blob_mask(96502, 0.12, cells=3, jag=0.1)
    c.paint(stain, "hosp_stain")
    c.shade[tide_ring(stain) & (white(96503) > 0.2)] -= 0.12
    c.shade -= np.clip(fbm(3, 4, 96504) - 0.5, 0, 1) * 0.35
    claw = Pen()
    for k in range(4):
        claw.line([(37 + k * 2.4, 36), (39 + k * 2.6, 46)], width=1)
    cm = claw.mask()
    c.paint(cm, "blood_dry")
    c.shade[cm] = 0.35
    c.shade[shift(cm, 0, 1) & ~cm] += 0.06
    tear = ragged(r, 12, 23, 3.5, 2.5, 10, 0.35)
    c.paint(tear, "paper")
    c.shade[tear] = (0.6 + (white(96505) - 0.5) * 0.4)[tear]
    c.shade[dilate(tear) & ~tear] -= 0.15
    return c.render(dither=0.5, grain=0.3, seed=96506)


def wall_wood_rot():
    """Dark raised-panel wainscoting gone soft with rot, fungus and a hole kicked through."""
    r = rng(9660)
    c = Canvas("rot_wood")
    px, py = XX % 32, YY % 32
    rail = py < 5
    stile = (px < 5) & ~rail
    frame = rail | stile
    gv = wood_grain(96601, XX, 26, 8.0)
    gh = wood_grain(96602, YY, 26, 8.0)
    c.shade = np.where(rail, 0.5 + (gh - 0.5) * 0.16, 0.5 + (gv - 0.5) * 0.16)
    c.shade += (fbm(8, 3, 96603, aspect=(4, 0.25)) - 0.5) * 0.12
    c.shade += emboss(frame, hi=0.14, lo=0.18, cast=0.22)
    field = (px >= 9) & (px < 28) & (py >= 9) & (py < 28)
    bev = ~frame & ~field
    tl = np.minimum(px - 5, py - 5) < np.minimum(31 - px, 31 - py)
    c.shade[bev & tl] += 0.1
    c.shade[bev & ~tl] -= 0.12
    c.shade += emboss(field, hi=0.12, lo=0.14) * field
    rot = fbm(3, 4, 96604) + (white(96605) - 0.5) * 0.1
    soft = rot > 0.6
    c.shade -= np.clip(rot - 0.45, 0, 1) * 0.5
    fungus = soft & (fbm(12, 2, 96606) > 0.62)
    c.paint(fungus, "mold_green")
    c.shade[fungus] = (0.45 + (white(96607) - 0.5) * 0.4)[fungus]
    spots = (white(96608) < 0.04) & soft
    c.paint(spots, "plaster_core")
    c.shade[spots] = 0.5
    hole = ragged(r, 46, 49, 6, 8, 18, 0.4)
    c.paint(hole, "void")
    c.shade[hole] = 0.08
    c.shade += emboss(~hole, hi=0.18, lo=0.0, cast=0.3, cast_len=2) * dilate(dilate(hole))
    splint = dilate(hole) & ~hole & (white(96609) < 0.5)
    c.paint(splint, "wood")
    c.shade[splint] = 0.7
    for _ in range(5):
        m = crack(r, r.integers(0, S), r.integers(0, S), r.integers(6, 16), r.choice((math.pi / 2, -math.pi / 2)),
                  wiggle=0.08, branch=0.0) & ~frame
        c.shade[m] -= 0.25
    st = rain_streaks(r, 6, 96610, lmin=10, lmax=26, wmax=2)
    c.shade -= st * 0.16
    return c.render(dither=0.5, grain=0.3, seed=96611)


def wall_morgue():
    """Morgue cold store: stainless drawer fronts with handles and card holders, one ajar."""
    r = rng(9670)
    c = Canvas("lab_seam")
    c.shade = np.full((S, S), 0.2) + (fbm(4, 3, 96701) - 0.5) * 0.1
    st = np.zeros((S, S))
    for x0 in (0, 32):
        for y0 in (0, 32):
            ajar = (x0, y0) == (32, 32)
            front = rect(x0 + 1, y0 + 2 if ajar else y0 + 1, 30, 30 if not ajar else 29)
            c.shade += emboss(front, hi=0.0, lo=0.0, cast=0.4 if ajar else 0.25, cast_len=2) * ~front
            c.paint(front, "lab_rail")
            sh = 0.6 + (fbm(16, 2, 96702 + x0 + y0, aspect=(0.25, 4)) - 0.5) * 0.12 + (fbm(3, 3, 96703 + x0) - 0.5) * 0.1
            c.shade[front] = sh[front]
            c.shade += emboss(front, hi=0.2, lo=0.24) * front
            oy = 1 if ajar else 0
            hb = rect(x0 + 8, y0 + 15 + oy, 16, 3)
            c.paint(hb, "chrome")
            c.shade[hb] = np.array([0.85, 0.6, 0.35])[np.clip(YY - y0 - 15 - oy, 0, 2)][hb]
            c.shade[(YY == y0 + 18 + oy) & (XX >= x0 + 8) & (XX < x0 + 24)] -= 0.2
            for mx in (x0 + 7, x0 + 24):
                mnt = rect(mx, y0 + 14 + oy, 2, 5)
                c.paint(mnt, "chrome")
                c.shade[mnt] = np.where(XX == mx, 0.7, 0.4)[mnt]
            holder = rect(x0 + 10, y0 + 5 + oy, 12, 6)
            card = rect(x0 + 11, y0 + 6 + oy, 10, 4)
            c.shade[holder] = 0.45
            c.shade += emboss(holder, hi=0.15, lo=0.15) * holder
            c.paint(card, "paper")
            c.shade[card] = 0.62
            lines = bars(r, y0 + 7 + oy, x0 + 12, x0 + 20, h=1, wmin=2, wmax=4) & card
            c.paint(lines, "ink_dark")
            c.shade[lines] = 0.4
            latch = rect(x0 + 26, y0 + 13 + oy, 2, 6)
            c.shade[latch] = 0.3
            if (x0, y0) == (32, 0):
                streak(st, r, x0 + 14, y0 + 31, 14, width=1, strength=1.0, wander=0.0)
                streak(st, r, x0 + 17, y0 + 31, 9, width=1, strength=1.0, wander=0.0)
    drip = st > 0.2
    c.paint(drip, "blood_dry")
    c.shade[drip] = 0.42
    c.shade -= np.clip(fbm(3, 4, 96704) - 0.55, 0, 1) * 0.35
    scratches(c, r, 10, 0.1)
    return c.render(dither=0.45, grain=0.2, seed=96705)


def door_hospital_old():
    """Abandoned ward door: chipped cream paint, a cracked wired window, a bloody hand print."""
    r = rng(9680)
    c = Canvas("paint_cream")
    c.shade = 0.6 + (fbm(3, 4, 96801) - 0.5) * 0.14 + (fbm(16, 2, 96802) - 0.5) * 0.05
    gap = (XX == 63) | (YY == 63)
    c.shade += emboss(~gap, hi=0.12, lo=0.14)
    fr = rect(38, 6, 14, 26)
    glass = rect(40, 8, 10, 22)
    c.paint(fr, "hdoor_frame")
    c.shade[fr] = 0.6
    c.shade += emboss(fr, hi=0.22, lo=0.24, cast=0.22) * dilate(fr)
    c.paint(glass, "glass")
    gx, gy = XX - 40, YY - 8
    g = 0.38 + (fbm(4, 2, 96803) - 0.5) * 0.16 + np.where((gx % 4 == 1) | (gy % 4 == 1), 0.12, 0.0)
    g = np.where(np.abs(gx + gy - 10) <= 1, g + 0.2, g)
    cr = np.zeros((S, S), bool)
    for a in (0.3, 1.5, 2.6, 3.9, 5.0):
        cr |= crack(r, 44, 17, r.integers(5, 11), a, wiggle=0.3, branch=0.2)
    g = np.where(cr, 0.85, g)
    c.shade[glass] = g[glass]
    c.shade[glass & ((gx == 0) | (gy == 0))] -= 0.22
    plate = rect(6, 30, 6, 14)
    c.paint(plate, "hdoor_frame")
    c.shade[plate] = (0.6 + (fbm(4, 2, 96804, aspect=(0.5, 4)) - 0.5) * 0.2)[plate]
    c.shade += emboss(plate, hi=0.22, lo=0.22, cast=0.18) * dilate(plate)
    kick = rect(3, 52, 57, 9)
    c.paint(kick, "hdoor_frame")
    c.shade[kick] = (0.5 + (fbm(4, 3, 96805, aspect=(0.5, 4)) - 0.5) * 0.25)[kick]
    c.shade += emboss(kick, hi=0.2, lo=0.22, cast=0.18) * dilate(kick)
    kr = kick & (fbm(6, 3, 96806) + (white(96807) - 0.5) * 0.3 > 0.62)
    c.paint(kr, "rust")
    paintm = c.is_("paint_cream")
    bias = np.where((XX < 4) | (XX > 58) | (YY > 44) | (YY < 3), 0.12, 0.0)
    chip_paint(c, paintm, 96808, 0.74, bias, under="primer")
    hand = handprint(20, 24)
    st = np.zeros((S, S))
    for x0 in (17, 19, 22):
        streak(st, r, x0, 27, r.integers(6, 14), width=1, strength=1.0, wander=0.05)
    blood = (hand | (st > 0.3)) & ~(white(96809) < 0.12)
    c.paint(blood, "blood_dry")
    c.shade[blood] = (0.5 + (fbm(8, 2, 96810) - 0.5) * 0.3)[blood]
    scuffs(c, r, 12, 46, 52, 0.18)
    st2 = rain_streaks(r, 6, 96811, lmin=8, lmax=22, wmax=2)
    c.shade -= st2 * 0.15 + np.clip(fbm(3, 4, 96812) - 0.5, 0, 1) * 0.45
    c.paint(gap, "hdoor_frame")
    c.shade[gap] = 0.12
    return c.render(dither=0.5, grain=0.3, seed=96813)


def door_cell():
    """Rusted iron cell door: riveted straps, a barred hatch, a food slot and a lock box."""
    r = rng(9690)
    c = Canvas("iron")
    c.shade = 0.5 + (fbm(4, 4, 96901) - 0.5) * 0.18 + (fbm(12, 3, 96902) - 0.5) * 0.08 + (white(96903) - 0.5) * 0.05
    gap = (XX == 63) | (YY == 63)
    straps = ((YY >= 2) & (YY < 7)) | ((YY >= 28) & (YY < 33)) | ((YY >= 56) & (YY < 61))
    straps |= ((XX >= 2) & (XX < 7)) | ((XX >= 56) & (XX < 61))
    straps &= ~gap
    c.shade[straps] += 0.06
    c.shade += emboss(straps, hi=0.2, lo=0.24, cast=0.28, cast_len=2)
    for x in range(10, 54, 7):
        for y in (3, 29, 57):
            stamp(c.shade, x, y, DOME_HEAD, DOME_SHADOW)
    for y in range(11, 54, 8):
        for x in (3, 57):
            stamp(c.shade, x, y, DOME_HEAD, DOME_SHADOW)
    hf = rect(20, 10, 24, 15)
    hole = rect(23, 12, 18, 10)
    c.shade[hf] += 0.04
    c.shade += emboss(hf, hi=0.2, lo=0.24, cast=0.25) * ~hole
    c.paint(hole, "void")
    c.shade[hole] = 0.1
    c.shade += emboss(~hole, hi=0.0, lo=0.0, cast=0.3) * hole
    for bx in (26, 31, 36):
        b = (XX >= bx) & (XX < bx + 2) & hole
        c.paint(b, "iron")
        c.shade[b] = np.where(XX == bx, 0.7, 0.42)[b]
    slot = rect(22, 38, 20, 7)
    c.shade[slot] += 0.05
    c.shade += emboss(slot, hi=0.2, lo=0.24, cast=0.25)
    sl = rect(24, 40, 16, 2)
    c.paint(sl, "void")
    c.shade[sl] = 0.08
    lock = rect(47, 34, 8, 12)
    c.paint(lock, "iron")
    c.shade[lock] = 0.6
    c.shade += emboss(lock, hi=0.24, lo=0.26, cast=0.3, cast_len=2)
    c.shade[39:42, 50] = 0.05
    c.shade[42, 50] = 0.05
    rust = fbm(5, 4, 96904) + (white(96905) - 0.5) * 0.25
    c.paint(rust > 0.62, "rust")
    c.paint(rust > 0.82, "rust_orange")
    st = rain_streaks(r, 10, 96906, ys=(7, 25, 33, 45), lmin=8, lmax=24, wmax=2, smin=0.6, smax=1.0)
    c.paint((st + (BAYER - 0.5) * 0.3 > 0.62) & ~hole, "rust")
    c.shade -= st * 0.1 + np.clip(fbm(3, 4, 96907) - 0.55, 0, 1) * 0.4
    c.paint(gap, "void")
    c.shade[gap] = 0.04
    return c.render(dither=0.55, grain=0.35, seed=96908)


def floor_linoleum():
    """Speckled sheet linoleum: worn path, stains, cigarette burns and a torn patch."""
    r = rng(9700)
    c = Canvas("lino")
    c.shade = 0.6 + (fbm(3, 4, 97001) - 0.5) * 0.12 + (fbm(12, 2, 97002) - 0.5) * 0.05
    c.shade[white(97003) < 0.08] += 0.12
    c.shade[white(97004) < 0.07] -= 0.14
    c.shade[XX == 0] -= 0.18
    c.shade[XX == 1] += 0.06
    path = np.clip(1 - np.abs(wrapd(XX + 0.5 + 6 * np.sin(2 * np.pi * YY / S), 34)) / 13, 0, 1)
    c.shade -= path * 0.12
    stain = blob_mask(97005, 0.12, cells=3, jag=0.12)
    c.paint(stain, "grime")
    c.shade[tide_ring(stain)] -= 0.14
    dry = ragged(r, 48, 14, 5, 4, 14, 0.35) | disc(54, 20, 1.2) | disc(42, 9, 0.9)
    c.paint(dry, "blood_dry")
    c.shade[dry] = (0.45 + (fbm(8, 2, 97006) - 0.5) * 0.3)[dry]
    c.shade[tide_ring(dry)] -= 0.12
    for bx, by in ((14, 50), (28, 22), (58, 44)):
        d = np.hypot(wrapd(XX + 0.5, bx), wrapd(YY + 0.5, by))
        c.shade[d < 2.6] -= 0.12
        c.mat[d < 1.3] = mat(c, "mold_black")
        c.shade[d < 1.3] = 0.3
    torn = ragged(r, 16, 34, 8, 6, 14, 0.3)
    c.paint(torn, "floor_conc")
    c.shade[torn] = np.where((XX + YY) % 3 == 0, 0.32, 0.42)[torn]
    c.shade += emboss(~torn, hi=0.12, lo=0.0, cast=0.3, cast_len=2) * dilate(dilate(torn))
    c.shade[dilate(torn) & ~torn] += 0.1
    c.shade -= np.clip(fbm(3, 4, 97007) - 0.5, 0, 1) * 0.4
    return c.render(dither=0.5, grain=0.3, seed=97008)


def floor_checker_dirty():
    """Small black and white checker tiles, grimy, cracked, two lost and a dark stain."""
    r = rng(9710)
    c = Canvas("tile_white")
    tx, ty = XX % 8, YY % 8
    face = (tx < 7) & (ty < 7)
    tid = (YY // 8) * 8 + XX // 8
    dark = ((XX // 8 + YY // 8) % 2) == 1
    tone = r.normal(0, 0.04, 64)
    c.paint(face & dark, "tile_black")
    c.paint(~face, "grout_dirty")
    c.shade = np.where(face, 0.6 + tone[tid], 0.4) + (fbm(6, 3, 97101) - 0.5) * 0.1
    c.shade += emboss(face, hi=0.12, lo=0.12, cast=0.12)
    c.shade[face & (tx == 1) & (ty == 1)] += 0.12
    lost = np.isin(tid, (21, 50)) & (face | dilate(face & np.isin(tid, (21, 50))))
    c.paint(lost, "floor_conc")
    c.shade[lost] = np.where((XX + YY) % 3 == 0, 0.3, 0.4)[lost]
    c.shade += emboss(~lost, hi=0.0, lo=0.0, cast=0.3, cast_len=2) * lost
    for t in (3, 12, 30, 44, 61):
        ys, xs = np.nonzero(tid == t)
        draw_crack(c, crack(r, xs.mean(), ys.mean(), 6, r.uniform(0, 6.28), wiggle=0.5, branch=0.4) & (tid == t) & face, 0.3, 0.05)
    g = fbm(3, 5, 97102)
    c.shade -= np.clip(g - 0.42, 0, 1) * 0.55
    c.shade[~face] -= (np.clip(g - 0.3, 0, 1) * 0.3)[~face]
    st = ragged(r, 40, 40, 9, 7, 16, 0.3) & ~lost
    c.paint(st & ~dark, "blood_dry")
    c.shade[st] -= 0.08
    c.shade[tide_ring(st)] -= 0.14
    return c.render(dither=0.5, grain=0.3, seed=97103)


def ceil_broken():
    """Rotten drop ceiling: water-stained tiles, one gone and one broken, joists showing."""
    r = rng(9720)
    c = Canvas("ceil_tile")
    grid = (XX % 32 < 2) | (YY % 32 < 2)
    tid = (YY // 32) * 2 + XX // 32
    tone = r.normal(0, 0.04, 4)
    c.shade = 0.56 + tone[tid] + (fbm(8, 3, 97201) - 0.5) * 0.1
    c.shade[white(97202) < 0.07] -= 0.12
    sag = np.exp(-(wrapd(XX + 0.5, 48) ** 2 + wrapd(YY + 0.5, 16) ** 2) / 90)
    c.shade -= sag * 0.2
    for sx, sy, rad, seed in ((48, 16, 10, 97203), (14, 12, 6, 97204)):
        n = fbm(4, 3, seed)
        d = np.hypot(wrapd(XX, sx), wrapd(YY, sy)) / rad + (n - 0.5) * 0.9
        stn = (d < 1.0) & ~grid
        c.paint(stn, "ceil_stain")
        c.shade[stn] -= 0.06
        c.shade[stn & ~erode(stn) & (white(seed + 1) > 0.15)] -= 0.3
        c.shade[stn & (np.abs(d - 0.55) < 0.06)] -= 0.14
    mold = (white(97205) < 0.1) & (fbm(4, 3, 97206) > 0.62) & ~grid
    c.paint(mold, "mold_black")
    c.shade[mold] = 0.4
    c.paint(grid, "ceil_grid")
    c.shade[grid] = 0.62
    c.shade[grid & ((XX % 32 == 1) | (YY % 32 == 1))] = 0.44
    c.shade += emboss(grid, hi=0.0, lo=0.0, cast=0.14) * ~grid
    # what lies above: dark void, timber joists and a pipe
    under = np.full((S, S), 0.1) + (fbm(3, 3, 97207) - 0.5) * 0.08
    jx = XX % 16
    joist = (jx >= 5) & (jx < 11)
    hole = (rect(34, 34, 30, 30) & ~grid) | (ragged(r, 20, 20, 9, 8, 16, 0.4) & ~grid & (tid == 0))
    c.paint(hole, "void")
    c.paint(hole & joist, "beam")
    c.shade[hole] = under[hole]
    c.shade[hole & joist] = (cyl((jx - 7.5) / 3.2) * 0.5 + 0.1 + (fbm(8, 3, 97208, aspect=(4, 0.25)) - 0.5) * 0.1)[hole & joist]
    pm = hole & (np.abs(YY + 0.5 - 49) < 2.2)
    c.paint(pm, "galv")
    c.shade[pm] = (cyl((YY + 0.5 - 49) / 2.2) * 0.5)[pm]
    c.shade += emboss(~hole, hi=0.0, lo=0.0, cast=0.3, cast_len=2) * hole
    edge = ~hole & ~grid & dilate(hole) & (white(97209) < 0.7)
    c.paint(edge, "plaster_core")
    c.shade[edge] = 0.55
    c.shade -= np.clip(fbm(3, 4, 97210) - 0.55, 0, 1) * 0.4 * ~hole
    return c.render(dither=0.5, grain=0.3, seed=97211)


def trim_horror():
    """Old wooden stair riser: worn rounded nosing, flaking green paint, nails, dirt."""
    r = rng(9730)
    c = Canvas("rot_wood")
    g = wood_grain(97301, YY, 22, 8.0)
    c.shade = 0.52 + (g - 0.5) * 0.16 + (fbm(8, 3, 97302, aspect=(0.25, 4)) - 0.5) * 0.16
    nose = YY < 7
    c.shade[nose] = (cyl((YY - 3) / 3.6) * 0.75 + 0.15 + (fbm(8, 2, 97303, aspect=(0.25, 4)) - 0.5) * 0.12)[nose]
    c.shade[YY == 7] -= 0.3
    c.shade[YY == 8] -= 0.12
    worn = np.clip(1 - np.abs(wrapd(XX + 0.5, 32)) / 18, 0, 1)
    c.shade[nose] += (worn * 0.16)[nose]
    edge = 36 + (fbm(4, 4, 97304, aspect=(1, 0.25)) - 0.5) * 14 + worn * 6
    pnt = (YY > edge) & ~(fbm(8, 3, 97305) + (white(97309) - 0.5) * 0.2 > 0.74)
    pnt = keep_big(erode(dilate(pnt)), 1) & ~nose
    c.paint(pnt, "paint_old")
    c.shade[pnt] = (0.55 + (fbm(8, 2, 97306) - 0.5) * 0.12)[pnt]
    c.shade += emboss(pnt, hi=0.1, lo=0.06, cast=0.15) * ~nose
    for _ in range(5):
        m = crack(r, r.integers(0, S), r.integers(10, 60), r.integers(8, 20), r.choice((0.0, math.pi)), wiggle=0.06, branch=0.0)
        c.shade[m & ~nose] -= 0.25
    for nx in (5, 37):
        for ny in (12, 50):
            c.paint(rect(nx, ny, 1, 1), "rust")
            c.shade[ny, nx] = 0.3
    scuffs(c, r, 12, 9, 30, 0.15)
    c.shade -= np.clip((YY - 48) / 15, 0, 1) * 0.2 + np.clip(fbm(3, 4, 97307) - 0.55, 0, 1) * 0.4
    return c.render(dither=0.5, grain=0.3, seed=97308)


TEXTURES += [
    ("wall_wallpaper", "Peeling Wallpaper", "wall", wall_wallpaper),
    ("wall_mold", "Moldy Plaster", "wall", wall_mold),
    ("wall_tile_blood", "Bloodstained Tiles", "wall", wall_tile_blood),
    ("wall_lath", "Exposed Lath", "wall", wall_lath),
    ("wall_padded", "Padded Cell", "wall", wall_padded),
    ("wall_wood_rot", "Rotting Wood Panels", "wall", wall_wood_rot),
    ("wall_morgue", "Morgue Drawers", "wall", wall_morgue),
    ("door_hospital_old", "Chipped Hospital Door", "door", door_hospital_old),
    ("door_cell", "Rusty Cell Door", "door", door_cell),
    ("floor_linoleum", "Stained Linoleum", "floor", floor_linoleum),
    ("floor_checker_dirty", "Dirty Checker Tiles", "floor", floor_checker_dirty),
    ("ceil_broken", "Broken Ceiling", "ceiling", ceil_broken),
    ("trim_horror", "Worn Wood Step", "trim", trim_horror),
]

# ---------------------------------------------------------------------------
# Theme packs and search words for the texture library. Every texture is in at
# least one pack; a texture may be in several. textures.json carries both.
# ---------------------------------------------------------------------------

# The editor's theme packs (src/editor/search.ts PACKS), in its order.
PACKS = ("classic", "industrial", "military", "scifi", "horror", "urban", "nature", "medieval", "fantasy", "ancient",
         "prehistoric", "hunting", "postapoc")

META = {
    # starter set and extended library
    "wall_concrete": ("urban industrial military", "concrete grey stain"),
    "wall_brick": ("urban classic", "brick red dirty"),
    "wall_hospital": ("horror", "hospital plaster tile green stain"),
    "wall_metal": ("industrial scifi", "steel metal panel rivet grey"),
    "wall_rust": ("industrial horror", "rust metal orange corrugated"),
    "wall_stone": ("classic", "stone block grey moss"),
    "wall_lab": ("scifi horror", "lab white panel clean"),
    "wall_bunker": ("military industrial", "concrete bunker hazard stripes"),
    "wall_damaged": ("horror urban", "plaster hole brick damage soot"),
    "door_metal": ("industrial military", "steel metal rivet grey"),
    "door_hospital": ("horror", "hospital green window paint"),
    "floor_concrete": ("industrial urban military", "concrete grey crack stain"),
    "floor_tile": ("horror", "tile checker green hospital"),
    "floor_metal": ("industrial military", "steel metal diamond tread plate"),
    "floor_damaged": ("horror urban", "tile broken damage dirt"),
    "ceil_panels": ("horror urban", "ceiling tile water stain"),
    "ceil_concrete": ("industrial military urban", "concrete grey crack"),
    "ceil_metal": ("industrial scifi", "steel metal bolt dark"),
    "ceil_vent": ("industrial urban", "vent grille metal"),
    "trim_step": ("industrial urban military", "step concrete yellow"),
    "wall_brick_red": ("urban", "brick red"),
    "wall_brick_grey": ("urban classic", "brick grey"),
    "wall_brick_painted": ("urban horror", "brick paint cream peeling"),
    "wall_stone_old": ("classic nature", "stone old brown"),
    "wall_masonry": ("classic", "stone carved ornate beige"),
    "wall_concrete_rebar": ("urban military industrial", "concrete rebar rust damage"),
    "wall_concrete_panels": ("urban military", "concrete panel beige"),
    "wall_marble": ("classic", "marble white"),
    "wall_rock": ("nature classic", "rock cave brown"),
    "wall_corrugated": ("industrial urban", "metal corrugated zinc grey"),
    "wall_grate": ("industrial scifi", "mesh grate metal"),
    "wall_hazard": ("industrial military", "hazard stripes yellow black"),
    "wall_machinery": ("industrial", "machine gauge pipe green"),
    "wall_control": ("industrial military scifi", "console screen buttons"),
    "door_security": ("military industrial scifi", "steel hazard security"),
    "wall_scifi": ("scifi", "panel light cyan"),
    "wall_computer": ("scifi military", "computer screen blue"),
    "wall_conduit": ("scifi", "energy green glow tube"),
    "wall_alien": ("scifi horror", "alien flesh organic purple"),
    "door_scifi": ("scifi", "door amber panel"),
    "wall_wood": ("classic urban", "wood planks brown"),
    "wall_wood_old": ("horror nature", "wood old grey planks"),
    "wall_logs": ("nature", "wood logs cabin"),
    "door_wood": ("classic urban horror", "wood brown door"),
    "wall_poster": ("urban", "poster brick red"),
    "wall_warning": ("industrial military", "sign warning yellow"),
    "wall_window": ("urban", "window night brick"),
    "wall_light": ("industrial military urban", "lamp light concrete"),
    "wall_pipes": ("industrial", "pipe cable red"),
    "wall_graffiti": ("urban", "graffiti paint concrete"),
    "floor_tile_dirty": ("horror urban", "tile white dirty"),
    "floor_grate": ("industrial scifi military", "grate metal mesh"),
    "floor_wood": ("classic urban", "wood planks brown"),
    "floor_stone": ("classic nature", "stone flagstone grey"),
    "floor_marble": ("classic", "marble checker black white"),
    "floor_dirt": ("nature", "dirt earth brown"),
    "floor_sand": ("nature", "sand desert yellow"),
    "floor_grass": ("nature", "grass green"),
    "floor_snow": ("nature", "snow white"),
    "floor_ice": ("nature", "ice blue frozen"),
    "floor_scifi": ("scifi", "metal panel cyan glow"),
    "floor_lava": ("classic nature", "lava fire orange hazard"),
    "floor_acid": ("classic scifi", "acid green hazard"),
    "floor_slime": ("classic horror", "slime green hazard"),
    "ceil_tiles": ("urban scifi", "ceiling tile white"),
    "ceil_beams": ("classic nature", "wood beam brown"),
    "ceil_pipes": ("industrial", "pipe cable concrete"),
    "ceil_scifi": ("scifi", "light panel dark"),
    # industrial pack
    "wall_steel_painted": ("industrial", "steel paint grey blue chipped"),
    "wall_riveted": ("industrial", "iron rivet plate rust"),
    "wall_insulated": ("industrial", "panel insulated pale grey"),
    "wall_pipes_vertical": ("industrial", "pipe valve red yellow"),
    "wall_boiler": ("industrial horror", "boiler furnace fire iron gauge"),
    "wall_fusebox": ("industrial", "electric fuse cabinet grey warning"),
    "door_loading": ("industrial military", "shutter roller door hazard"),
    "floor_concrete_oily": ("industrial urban", "concrete oil stain grey"),
    "floor_hazard": ("industrial military", "hazard stripes yellow black concrete"),
    "ceil_catwalk": ("industrial", "catwalk grate beam rust"),
    "ceil_duct": ("industrial", "duct air metal concrete"),
    "trim_hazard": ("industrial", "step hazard steel yellow"),
    # military pack
    "wall_blast": ("military", "concrete blast steel bolt"),
    "wall_olive": ("military", "olive paint block barracks"),
    "wall_armory": ("military", "olive steel stencil star ammo"),
    "wall_camo": ("military nature", "camo net green brown"),
    "wall_sandbags": ("military", "sandbag burlap brown"),
    "wall_command": ("military", "console radar screen olive"),
    "door_blast": ("military", "blast olive hazard wheel"),
    "door_hangar": ("military industrial", "hangar steel ribbed grey"),
    "floor_rubber": ("military industrial", "rubber mat black"),
    "floor_painted": ("military industrial", "concrete paint olive grey"),
    "floor_marked": ("military industrial", "concrete paint line yellow"),
    "floor_steel_deck": ("military industrial", "steel deck olive weld"),
    "ceil_bunker": ("military", "concrete beam lamp light"),
    "trim_bunker": ("military", "step olive concrete white"),
    # sci-fi pack
    "wall_bulkhead": ("scifi", "bulkhead panel steel dark"),
    "wall_white_panel": ("scifi", "white panel lab clean blue"),
    "wall_light_strip": ("scifi", "light strip white panel dark"),
    "wall_hex": ("scifi", "hex panel cyan dark"),
    "wall_reactor": ("scifi", "reactor core cyan glow hazard"),
    "wall_cryo": ("scifi horror", "cryo pod frost ice white"),
    "door_airlock": ("scifi", "airlock hazard porthole red"),
    "door_observation": ("scifi", "window space stars planet white"),
    "floor_glow_grid": ("scifi", "grid glow cyan dark"),
    "floor_lab": ("scifi", "white tile lab clean"),
    "floor_deck": ("scifi", "deck plate steel blue"),
    "ceil_light_panel": ("scifi", "light panel white"),
    "trim_scifi": ("scifi", "step cyan dark"),
    # horror pack
    "wall_wallpaper": ("horror urban", "wallpaper peeling stain"),
    "wall_mold": ("horror", "mold plaster damp green black"),
    "wall_tile_blood": ("horror", "tile white blood"),
    "wall_lath": ("horror urban", "plaster lath wood hole crack"),
    "wall_padded": ("horror", "padded cell cushion stain"),
    "wall_wood_rot": ("horror", "wood rot panel brown mold"),
    "wall_morgue": ("horror scifi", "morgue drawer steel"),
    "door_hospital_old": ("horror", "hospital paint chipped blood"),
    "door_cell": ("horror military", "cell iron rust bars"),
    "floor_linoleum": ("horror urban", "linoleum stain worn"),
    "floor_checker_dirty": ("horror urban classic", "tile checker black white dirty"),
    "ceil_broken": ("horror urban", "ceiling tile broken beam stain"),
    "trim_horror": ("horror", "step wood old paint"),
}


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


def review_sheet(items, path, title):
    """3 x 3 tiled review sheet (at 1x) for one set: seams and repetition show at once."""
    cols, cell, pad, label_h, title_h = 6, 3 * S, 10, 18, 30
    rows = math.ceil(len(items) / cols)
    W = pad + cols * (cell + pad)
    H = title_h + rows * (cell + label_h + pad) + pad
    sheet = Image.new("RGB", (W, H), (20, 20, 24))
    draw = ImageDraw.Draw(sheet)
    font, tfont = _font(12), _font(16)
    draw.text((pad, 8), title, fill=(210, 206, 190), font=tfont)
    for i, (tid, img) in enumerate(items):
        x = pad + (i % cols) * (cell + pad)
        y = title_h + (i // cols) * (cell + label_h + pad)
        sheet.paste(Image.fromarray(np.tile(img, (3, 3, 1))), (x, y))
        draw.text((x, y + cell + 3), tid, fill=(185, 182, 170), font=font)
    sheet.save(path)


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
    ids = [t[0] for t in TEXTURES]
    assert len(set(ids)) == len(ids) and set(ids) == set(META), set(ids) ^ set(META)
    for tid, name, cat, fn in TEXTURES:
        img = grade(fn())
        assert img.shape == (S, S, 3) and img.dtype == np.uint8, tid
        Image.fromarray(img, "RGB").save(TEX_DIR / f"{tid}.png")
        avg = "#%02x%02x%02x" % tuple(int(round(v)) for v in img.reshape(-1, 3).mean(0))
        packs, tags = (v.split() for v in META[tid])
        assert packs and set(packs) <= set(PACKS), tid
        assert tags and all(t == t.lower() for t in tags), tid
        meta.append({"id": tid, "name": name, "category": cat, "avg": avg, "packs": packs, "tags": tags})
        images.append((tid, img))
        sx, sy = seam_score(img)
        print(f"{tid:15s} {avg}  colours {len(np.unique(img.reshape(-1, 3), axis=0)):3d}"
              f"  seam-x {sx:4.2f}  seam-y {sy:4.2f}")
    (TEX_DIR / "textures.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8", newline="\n")
    # contact sheets, 60 textures a page (the first page keeps its old name)
    for p in range(0, len(images), 60):
        name = "contact_sheet.png" if p == 0 else f"contact_sheet_{p // 60 + 1}.png"
        contact_sheet(images[p:p + 60], OUT_DIR / name)
    # 3 x 3 tiled review sheets, one per set of the expansion library
    rev = OUT_DIR / "textures"
    rev.mkdir(parents=True, exist_ok=True)
    by_id = dict(images)
    for group, ids in SETS.items():
        review_sheet([(i, by_id[i]) for i in ids], rev / f"review_{group}.png", f"{group}: each texture tiled 3 x 3 at 1x")
    print(f"wrote {len(meta)} textures to {TEX_DIR}")
    print(f"wrote contact sheets to {OUT_DIR} and {len(SETS)} review sheets to {rev}")


# ===========================================================================
# Asset library expansion (textures 121+): coherent sets for every theme the
# catalog asks for (structural, industrial, military, medical and horror,
# sci-fi, fantasy and ancient, natural ground, doors, windows). As before this
# only adds palettes, helpers and textures; earlier PNGs stay byte-identical.
# Each texture registers itself with @tex(id, name, category, packs, tags, set);
# the set names the review sheet it appears on (tools/art/out/textures/).
# ===========================================================================

LIB = []


def tex(tid, name, cat, packs, tags, group):
    def deco(fn):
        LIB.append((tid, name, cat, fn, packs, tags, group))
        return fn
    return deco


PAL.update({
    # structural
    "efflor":       ramp("5c5c56 7a7a72 9a9a90 b8b8ac cacabe", 5),
    "paint_teal":   ramp("16302e 22423f 30564f 406a62 527e74 649084", 7),
    "paint_pale":   ramp("56574f 74756b 929388 abac9f bdbeb0 c9cabb", 8),
    "pinstripe":    ramp("3a0e0c 5a1612 7a2018 942c20", 4),
    "plaster":      ramp("5a5446 7a7262 989080 b0a896 c2baa6 cec6b2", 8),
    "plaster_grim": ramp("2e2a22 443e32 5c5444 726a56 867c66 968c74", 8),
    "drywall":      ramp("5e5e5a 7e7e78 9e9d96 b6b5ac c6c5bb d0cfc4", 8),
    "cove":         ramp("121314 1c1e20 282b2e 363a3e 464a4f", 5),
    "cmu":          ramp("2e2e2c 464642 5e5e58 76756e 8c8b82 9e9d93", 8),
    "board_conc":   ramp("24241f 3a3933 52504a 6a6860 817e74 958f84", 8),
    "galv_dull":    ramp("2a2e30 41474a 5a6164 737a7c 8a9091 9ea3a3", 8),
    "brushed":      ramp("34383c 4e5357 6a6f73 878c90 a1a6a9 b6babc c6c9ca", 9),
    "alu":          ramp("464c52 646b72 848b91 a1a8ad b9bec2 cacfd2", 8),
    "copper_sheet": ramp("361a0e 552a16 76401f 965a2c ae723c c28a50 cea064", 9),
    "copper_dark":  ramp("1e100a 2e1a10 422616 563220 663e28", 5),
    "verdigris":    ramp("1c362e 2a4e42 3c6a58 528470 6c9c86 88b29a", 7),
    "bronze":       ramp("2a1c0c 463014 66461e 86602a a07a3a b8944e c8a862", 9),
    "glaze_white":  ramp("666a68 888c88 a6aaa4 bec1ba ced1c9 d8dad2", 8),
    "glaze_cream":  ramp("665e48 887f64 a89e80 c0b698 d0c6a8 dad0b2", 8),
    "glaze_navy":   ramp("141c30 1e2a48 2a3a62 3a4c7a 4e6290", 6),
    "glaze_blue":   ramp("26384a 344c62 46627a 5a7890 6e8ca2", 6),
    "adhesive":     ramp("3a3832 524f46 6a665a 7e796b", 4),
    "granite":      ramp("2c2526 463c3c 625454 7e6c68 96827c aa968e", 8),
    "granite_dk":   ramp("0e0d0e 18171a 222124 2e2c30", 4),
    "granite_lt":   ramp("8e8884 a8a29c c0bab2 d0cac0", 4),
    "sandstone":    ramp("4a2a16 6a3e20 8a542c a86c3a be8450 cc9a66 d6ae7c", 9),
    "sandstone_dk": ramp("2a170c 3e2412 52321a 643e22", 4),
    "slate":        ramp("15171c 21252c 2f343c 3d434c 4c535d 5c636e", 8),
    "slate_rust":   ramp("2a1c14 3e2a1c 543a26 684a32", 4),
    "slate_green":  ramp("1a2220 263230 344440 44564e", 4),
    "fossil":       ramp("6a604c 8a7e66 a69a80 bcb096", 4),
    "siding":       ramp("4e4e48 6e6e66 8e8e84 a8a89c bcbcae c8c8ba", 8),
    "barn":         ramp("221c16 342b22 4a3f33 605446 766a5a 8a7e6c 9a8e7c", 9),
    "sky_refl":     ramp("1c2a3a 2a4058 3a5878 50749a 7094b8 98b6d0 c0d4e4", 9),
    "mullion":      ramp("16181a 24272a 363a3e 4c5156 646a70 7c8288", 7),
    "wired_glass":  ramp("1e2a28 2c3c38 3e524c 546a62 6c847a 88a094", 7),
    "wire":         ramp("1a1c1c 2a2c2c 3c3e3e 505252", 4),
    "conc_dark":    ramp("1a1a18 282825 383733 4a4843 5c5952 6c695f", 8),
    "popcorn":      ramp("5a5850 7a776c 989488 b0ac9e c2bdae ccc8b8", 8),
    "lath":         ramp("1e140c 2e2014 42301e 56402a 6a5236", 6),
    "deck_rust":    ramp("1e0f08 34180c 4e2412 68321a 7e4224 905230", 8),
    "moss_bright":  ramp("1c2810 2a3c16 3a521c 4c6824 607e2e", 6),
})


# ---------------------------------------------------------------------------
# Expansion helpers: block and tile layouts, stone dressing, damage overlays
# ---------------------------------------------------------------------------

def course_layout(r, heights, lengths, offsets=None):
    """Ashlar courses: `heights` (summing to 64) split into blocks whose lengths
    come from `lengths` and sum to 64 per course, each course shifted at random.
    Returns block id, local x and y, block width and height (per pixel), count."""
    bid, ux, uy, bw, bh = (np.zeros((S, S), int) for _ in range(5))
    n, y, mn = 0, 0, min(lengths)
    for ci, h in enumerate(heights):
        parts, tot = [], 0
        while tot < S:
            L = int(r.choice(lengths))
            if S - tot - L < mn:
                L = S - tot
            parts.append(L)
            tot += L
        x = int(r.integers(0, S)) if offsets is None else offsets[ci]
        rows = np.arange(y, y + h) % S
        for L in parts:
            ix = np.ix_(rows, np.arange(x, x + L) % S)
            bid[ix], bw[ix], bh[ix] = n, L, h
            ux[ix] = np.arange(L)[None, :]
            uy[ix] = np.arange(h)[:, None]
            n += 1
            x += L
        y += h
    return bid, ux, uy, bw, bh, n


def grid_layout(tw, th, stagger=0, ox=0, oy=0):
    """Regular tiles tw x th (dividing 64), every other row shifted by `stagger`."""
    yy = (YY + oy) % S
    row = yy // th
    xx = (XX + ox + (row % 2) * stagger) % S
    return row * (S // tw + 1) + xx // tw, xx % tw, yy % th


def block_faces(ux, uy, bw, bh, mortar=1):
    """Face mask (joint at each block's right and bottom) and distance to the face edge."""
    face = (ux < bw - mortar) & (uy < bh - mortar)
    ed = np.minimum(np.minimum(ux, uy), np.minimum(bw - mortar - 1 - ux, bh - mortar - 1 - uy))
    return face, ed.astype(float)


def dress_stone(c, r, seed, bid, n, face, ed, base=0.55, bevel=2.0, tone=0.06, rough=0.25, chip=0.5, k=1.0,
                joint=0.4):
    """Shade cut stone: block tones, rough faces, rounded arrises and chipped
    edges; joints sit back in shadow. Returns the intact face mask."""
    nz = fbm(8, 3, seed) + (white(seed + 1) - 0.5) * 0.5
    chipped = face & (ed < 3) & (ed + (nz - 0.5) * 6 * chip < 0.4)
    fc = face & ~chipped
    t = r.normal(0, tone, n)
    h = np.where(fc, np.sqrt(np.clip((ed + 0.5) / bevel, 0, 1)) + (fbm(6, 4, seed + 2) - 0.5) * rough, -0.5)
    h = np.where(chipped, -0.2 + (white(seed + 3) - 0.5) * 0.3, h)
    c.shade = np.where(face, base + t[bid], joint + (fbm(16, 2, seed + 4) - 0.5) * 0.2) + h * 0.1 + relief(h, k)
    c.shade += emboss(fc, hi=0.0, lo=0.0, cast=0.14, cast_len=2) * ~fc
    return fc


def glaze_tiles(c, tid, ux, uy, tw, th, seed, grout=1, tone=0.035, base=0.68, sheen=0.06):
    """Glazed ceramic tiles: pillowed edges, a soft sheen and a little tone per tile."""
    face = (ux < tw - grout) & (uy < th - grout)
    t = rng(seed).normal(0, tone, int(tid.max()) + 1)
    c.shade = np.where(face, base + t[tid], 0.42 + (fbm(16, 2, seed + 1) - 0.5) * 0.2)
    c.shade[face & ((ux == 0) | (uy == 0))] += 0.1
    c.shade[face & ((ux == tw - grout - 1) | (uy == th - grout - 1))] -= 0.12
    gl = np.exp(-((ux - uy * tw / th * 0.8 - tw * 0.25) / (tw * 0.18)) ** 2)
    c.shade += np.where(face, gl * sheen, 0)
    c.shade += np.where(face, (fbm(8, 2, seed + 2) - 0.5) * 0.05, 0)
    return face


def plain_noise(c, seed, base=0.55, big=0.2, fine=0.07):
    c.shade = base + (fbm(4, 4, seed) - 0.5) * big + (fbm(16, 2, seed + 1) - 0.5) * fine


def grime(c, seed, level=0.55, amount=0.4, cells=3):
    c.shade -= np.clip(fbm(cells, 4, seed) - level, 0, 1) * amount


def bullet_hole(c, r, x, y, under=None, size=1.0, soot=0.1):
    """Bullet strike: dark hole, a ragged crater of brighter broken material,
    a faint soot ring and a few short radial cracks. Returns the crater mask."""
    d = np.hypot(wrapd(XX + 0.5, x), wrapd(YY + 0.5, y))
    s = int(r.integers(1, 10 ** 6))
    crater = d < size * 2.4 + (white(s) - 0.5) * 1.4
    core = d < size * 1.0
    ring = (d < size * 4.5) & ~crater
    c.shade[ring] -= (soot * (1 - d / (size * 4.5)))[ring]
    if under:
        c.paint(crater & ~core, under)
    c.shade[crater] = (0.6 + (white(s + 1) - 0.5) * 0.25 - (d / (size * 2.4)) * 0.12)[crater]
    c.shade += emboss(~crater, hi=0.0, lo=0.0, cast=0.22) * crater
    c.shade[core] = 0.04
    for _ in range(int(r.integers(2, 5))):
        a = r.uniform(0, 2 * math.pi)
        m = crack(r, x + math.cos(a) * 2.2 * size, y + math.sin(a) * 2.2 * size, r.integers(2, 6), a, 0.3, 0.0)
        draw_crack(c, m & ~crater, 0.18, 0.04)
    return crater


def blood_splat(c, r, cx, cy, rad, seed, drips=3, fresh=True, droplets=None, toward=None):
    """A blood splash: a ragged pool, flung droplets (toward an angle, if given)
    and runs dripping down. Returns its mask."""
    m = ragged(r, cx, cy, rad, rad * 0.8, n=18, jag=0.45)
    for _ in range(int(rad * 3) if droplets is None else droplets):
        a = r.uniform(0, 2 * math.pi) if toward is None else toward + r.normal(0, 0.45)
        dd = rad * r.uniform(1.0, 2.4)
        m |= disc(cx + math.cos(a) * dd, cy + math.sin(a) * dd, r.uniform(0.4, 1.2))
    run = np.zeros((S, S))
    for _ in range(drips):
        streak(run, r, cx + r.uniform(-rad * 0.8, rad * 0.8), cy + rad * 0.4, r.integers(6, 22), width=1,
               strength=1.0, wander=0.03)
    m |= run > 0.3
    c.paint(m, "blood" if fresh else "blood_dry")
    c.shade[m] = (0.48 + (fbm(6, 2, seed) - 0.5) * 0.3)[m]
    c.shade[tide_ring(m)] -= 0.12
    c.shade[m & (white(seed + 1) < 0.03)] += 0.3
    return m


def scorch(c, cx, cy, rx, ry, seed, amount=0.5, core_mat="soot"):
    """Soot burn: darkening that fades out from (cx, cy) with a burnt-black core."""
    d = np.hypot(wrapd(XX + 0.5, cx) / rx, wrapd(YY + 0.5, cy) / ry) + (fbm(6, 3, seed) - 0.5) * 0.8
    c.shade -= np.clip(1 - d, 0, 1) ** 0.7 * amount
    core = d < 0.4
    if core_mat:
        c.paint(core, core_mat)
    return core


def peel(c, seed, level, under_mat, under_shade, mask=None, k=2):
    """Paint flaking off (to `under_mat` with `under_shade`), lit flake edges."""
    p = (fbm(3, 5, seed) + (white(seed + 1) - 0.5) * 0.1) > level
    p = keep_big(erode(dilate(p)), k)
    if mask is not None:
        p &= mask
    c.paint(p, under_mat)
    c.shade[p] = under_shade[p] if isinstance(under_shade, np.ndarray) else under_shade
    c.shade += emboss(~p, hi=0.14, lo=0.05, cast=0.28) * dilate(p)
    return p


def long_crack(r, x, y, length, angle, wiggle=0.25, branch=0.03):
    """A long structural crack: a 1 px line whose trunk thickens to 2 px."""
    m = crack(r, x, y, length, angle, wiggle, branch)
    thick = m & (fbm(4, 2, int(r.integers(1, 10 ** 6))) > 0.45)
    return m, m | shift(thick, 0, 1)


# ---------------------------------------------------------------------------
# Structural materials and their damaged versions
# ---------------------------------------------------------------------------

@tex("wall_concrete_cracked", "Cracked Concrete", "wall", "urban industrial horror postapoc", "concrete crack grey damage",
     "structural")
def wall_concrete_cracked():
    """Cast concrete split by two long cracks, damp along them, salts weeping out."""
    r = rng(200100)
    c = Canvas("concrete")
    plain_noise(c, 200101, 0.54, 0.28, 0.09)
    c.shade[40, :] -= 0.12                                       # pour line
    c.shade[41, :] += 0.04
    specks(c, 200102, 0.012, 0.2)
    thin, wide = long_crack(r, 6, 2, 70, 1.25, 0.22)
    t2, w2 = long_crack(r, 50, 30, 44, 2.6, 0.22)
    thin |= t2
    wide |= w2
    damp = dilate(dilate(wide)) & ~wide
    c.shade[damp] -= 0.05
    c.shade[wide] = 0.16
    c.shade[wide & ~thin] = 0.3
    c.shade[shift(wide, 1, 0) & ~wide] += 0.1
    # spalled chips where the cracks fork
    for x, y in ((14, 21), (42, 44)):
        sp = ragged(r, x, y, 3.2, 2.4, 12, 0.35)
        c.shade[sp] = (0.36 + (white(200103) - 0.5) * 0.3)[sp]
        c.shade += emboss(~sp, hi=0.0, lo=0.0, cast=0.26, cast_len=2) * sp
    # efflorescence: white salts weeping from the cracks
    st = np.zeros((S, S))
    ys, xs = np.nonzero(wide)
    for k in r.choice(len(xs), 10, replace=False):
        streak(st, r, xs[k], ys[k] + 1, r.integers(4, 12), width=int(r.integers(1, 3)), strength=r.uniform(0.6, 1), wander=0.1)
    salt = (st + (BAYER - 0.5) * 0.3 > 0.5) & ~wide
    c.paint(salt, "efflor")
    c.shade[salt] = (0.55 + st * 0.3)[salt]
    st2 = rain_streaks(r, 6, 200104, lmin=10, lmax=26)
    c.shade -= st2 * 0.2
    grime(c, 200105, 0.55, 0.45)
    return c.render(dither=0.6, grain=0.45, seed=200106)


@tex("wall_concrete_painted", "Painted Concrete", "wall", "urban horror", "concrete paint cream teal peeling stripe",
     "structural")
def wall_concrete_painted():
    """Institutional paint on cast concrete: cream above, teal below a red pinstripe."""
    r = rng(200200)
    c = Canvas("paint_pale")
    lower = YY >= 40
    c.paint(lower, "paint_teal")
    c.shade = 0.66 + (fbm(4, 4, 200201) - 0.5) * 0.1 + (fbm(16, 2, 200202, aspect=(0.5, 2)) - 0.5) * 0.06
    c.shade[lower] -= 0.08
    stripe = (YY == 38) | (YY == 39)
    c.paint(stripe, "pinstripe")
    c.shade[stripe] = 0.6
    c.shade[YY == 37] -= 0.06
    c.shade[YY == 40] -= 0.08
    conc = 0.5 + (fbm(8, 3, 200203) - 0.5) * 0.3 + (white(200204) - 0.5) * 0.12
    bias = np.clip((YY - 44) / 20.0, 0, 1) * 0.16
    p = (fbm(6, 4, 200205) + (white(200206) - 0.5) * 0.12 + bias) > 0.74
    p = keep_big(erode(dilate(p)), 1)
    c.paint(p, "concrete")
    c.shade[p] = conc[p]
    c.shade += emboss(~p, hi=0.16, lo=0.05, cast=0.26) * dilate(p)
    st = rain_streaks(r, 7, 200207, lmin=12, lmax=30, wmax=2)
    c.shade -= st * 0.14
    scuffs(c, r, 14, 52, 63, 0.16)
    grime(c, 200208, 0.6, 0.35)
    return c.render(dither=0.5, grain=0.25, seed=200209)


@tex("wall_concrete_board", "Board-Formed Concrete", "wall", "urban industrial military", "concrete board wood imprint grey worn",
     "structural")
def wall_concrete_board():
    """Concrete cast against rough planks: each board's grain is printed in it."""
    r = rng(200300)
    c = Canvas("board_conc")
    edges = [0]
    while edges[-1] < S:
        edges.append(edges[-1] + int(r.integers(6, 10)))
    edges[-1] = S
    row = np.searchsorted(np.array(edges[1:]), YY, side="right")
    ly = YY - np.array(edges)[row]
    tone = r.normal(0, 0.05, len(edges))
    ph = r.uniform(0, 6.28, len(edges))
    g = 0.5 + 0.5 * np.sin(2 * np.pi * 9 * XX / S + 7 * fbm(3, 4, 200301, aspect=(1, 0.3)) + ph[row] + 2 * np.pi * 9 * YY / S)
    c.shade = 0.55 + tone[row] + (g - 0.5) * 0.12 + (fbm(4, 4, 200302) - 0.5) * 0.14
    c.shade[ly == 0] += 0.12                                     # fin squeezed between boards
    c.shade[(ly == 1)] -= 0.08
    specks(c, 200303, 0.02, 0.2)
    st = rain_streaks(r, 9, 200304, lmin=10, lmax=34)
    c.shade -= st * 0.22
    grime(c, 200305, 0.55, 0.45)
    c.paint((st + (BAYER - 0.5) * 0.3 > 0.62), "concrete_wet")
    return c.render(dither=0.55, grain=0.4, seed=200306)


@tex("wall_concrete_stained", "Stained Concrete", "wall", "horror industrial urban", "concrete stain rust water dirty",
     "structural")
def wall_concrete_stained():
    """Concrete soaked by years of leaks: rust runs, tide marks and green damp low down."""
    r = rng(200400)
    c = Canvas("concrete")
    plain_noise(c, 200401, 0.5, 0.26, 0.08)
    specks(c, 200402, 0.012, 0.2)
    st = np.zeros((S, S))
    for x0 in (5, 9, 22, 37, 40, 55):
        streak(st, r, x0 + int(r.integers(-1, 2)), int(r.integers(0, 6)), r.integers(30, 60), width=int(r.integers(2, 5)),
               strength=r.uniform(0.7, 1.0), wander=0.08)
    st *= 0.55 + 0.45 * fbm(8, 2, 200403, aspect=(2, 0.25))
    rust = (st + (BAYER - 0.5) * 0.25 > 0.45)
    c.paint(rust, "rust_stain")
    c.shade -= st * 0.3
    for k, (bx, by) in enumerate(((18, 14), (48, 36))):
        blob = disc(bx, by, 9) & blob_mask(200404 + k, 0.5, 4, 4)
        c.shade[blob] -= 0.06
        c.shade[tide_ring(blob)] -= 0.14
    edge = 50 + (fbm(4, 3, 200406, aspect=(1, 0.25)) - 0.5) * 16
    damp = (YY > edge) & ((white(200407) - 0.5) * 2 + (YY - edge) > 0)
    c.paint(damp & (fbm(8, 3, 200408) + (YY - edge) / 30 > 0.75), "moss")
    c.shade[damp] -= 0.1
    c.shade[tide_ring(damp)] -= 0.08
    grime(c, 200409, 0.5, 0.5)
    return c.render(dither=0.6, grain=0.45, seed=200410)


@tex("wall_cinderblock", "Cinder Block", "wall", "urban industrial military postapoc", "concrete block cinder grey",
     "structural")
def wall_cinderblock():
    """Raw grey concrete blocks, open-textured, in tooled mortar joints."""
    r = rng(200500)
    c = Canvas("cmu")
    bid, face, ux, uy = brick_layout(bw=32, bh=16, mortar=2, stagger=16, yoff=3)
    nb = int(bid.max()) + 1
    t = r.normal(0, 0.05, nb)
    c.shade = np.where(face, 0.58 + t[bid], 0.5) + (fbm(8, 3, 200501) - 0.5) * 0.1
    pores = (white(200502) < 0.12) & face
    c.shade[pores] -= 0.16
    c.shade[shift(pores, 1, 1) & ~pores & face] += 0.05
    c.shade += emboss(face, hi=0.1, lo=0.12, cast=0.0)
    joint = ~face
    c.paint(joint, "mortar")
    c.shade[joint] = (0.48 + (white(200503) - 0.5) * 0.12)[joint]
    c.shade[joint & ((uy == 14) | (ux == 30))] -= 0.12           # tooled concave joint
    for b in r.choice(nb, 5, replace=False):
        ys, xs = np.nonzero((bid == b) & face & ((ux < 3) | (ux > 27)) & ((uy < 3) | (uy > 11)))
        if len(xs):
            k = int(r.integers(0, len(xs)))
            ch = disc(xs[k], ys[k], r.uniform(1.6, 2.6)) & face
            c.shade[ch] -= 0.14
    st = rain_streaks(r, 6, 200504, lmin=10, lmax=28)
    c.shade -= st * 0.18
    grime(c, 200505, 0.55, 0.4)
    return c.render(dither=0.55, grain=0.4, seed=200506)


@tex("wall_plaster", "Plaster Wall", "wall", "urban classic medieval", "plaster cream smooth wall",
     "structural")
def wall_plaster():
    """Hand-troweled lime plaster: soft swirls, a hairline crack, a chipped spot."""
    r = rng(200600)
    c = Canvas("plaster")
    sw = np.sin(2 * np.pi * (XX * 2 + YY) / S * 3 + 6 * fbm(2, 4, 200601)) * 0.5 + 0.5
    c.shade = 0.66 + (fbm(4, 4, 200602) - 0.5) * 0.1 + (sw - 0.5) * 0.04 + (fbm(16, 2, 200603) - 0.5) * 0.04
    c.shade += relief(fbm(8, 3, 200604), 0.6)
    m = crack(r, 40, 6, 34, 1.9, 0.45, 0.08)
    draw_crack(c, m, 0.2, 0.05)
    ch = ragged(r, 12, 50, 2.6, 2.0, 10, 0.4)
    c.paint(ch, "plaster_core")
    c.shade[ch] = 0.45
    c.shade += emboss(~ch, hi=0.0, lo=0.0, cast=0.2) * ch
    grime(c, 200605, 0.62, 0.25)
    c.shade -= np.clip((YY - 50) / 14.0, 0, 1) * 0.06
    return c.render(dither=0.45, grain=0.2, seed=200606)


@tex("wall_plaster_dirty", "Grimy Plaster", "wall", "horror urban postapoc", "plaster dirty grime smoke stain brick",
     "structural")
def wall_plaster_dirty():
    """Smoke-browned plaster: hand smears, scrapes and chips down to red brick."""
    r = rng(200700)
    c = Canvas("plaster_grim")
    c.shade = 0.62 + (fbm(4, 4, 200701) - 0.5) * 0.18 + (fbm(16, 2, 200702) - 0.5) * 0.05
    c.shade -= np.clip((20 - YY) / 20.0, 0, 1) * (0.12 + fbm(6, 3, 200703) * 0.12)       # smoke near the top
    for hx, hy in ((14, 34), (19, 31), (47, 40)):
        hp = handprint(hx, hy)
        c.shade[hp] -= 0.2
    sm = np.zeros((S, S))
    streak(sm, r, 15, 38, 16, width=4, strength=0.7, wander=0.15)
    c.shade -= sm * 0.12
    bid, face, ux, uy = brick_layout(yoff=2)
    under = np.where(face, 0.5 + rng(200704).normal(0, 0.07, 64)[bid % 64], 0.6)
    for k, (cx, cy, rx, ry) in enumerate(((50, 12, 8, 6), (10, 54, 9, 5), (34, 50, 3, 2))):
        hole = ragged(r, cx, cy, rx, ry, 14, 0.4)
        c.paint(hole & face, "brick")
        c.paint(hole & ~face, "mortar_light")
        c.shade[hole] = (under + emboss(face, 0.12, 0.14, 0.2))[hole]
        c.shade += emboss(~hole, hi=0.16, lo=0.0, cast=0.3, cast_len=2) * dilate(hole)
    scratches(c, r, 12, -0.1, 4, 12)
    st = rain_streaks(r, 6, 200705, lmin=8, lmax=24)
    c.shade -= st * 0.16
    grime(c, 200706, 0.5, 0.5)
    return c.render(dither=0.5, grain=0.35, seed=200707)


@tex("wall_drywall", "Drywall", "wall", "urban", "drywall office white plaster board",
     "structural")
def wall_drywall():
    """Painted plasterboard: a taped seam, screw pops, a scuff and a grey cove base."""
    r = rng(200800)
    c = Canvas("drywall")
    c.shade = 0.7 + (fbm(4, 4, 200801) - 0.5) * 0.06 + (fbm(16, 2, 200802) - 0.5) * 0.04
    seam = np.exp(-((wrapd(XX + 0.5, 0)) / 3.0) ** 2)
    c.shade += seam * 0.03 + relief(seam, 0.6)
    for y in range(6, 56, 12):
        for x in (8, 24, 40, 56):
            if r.random() < 0.6:
                c.shade[y, x] += 0.05
                c.shade[y + 1, x] -= 0.05
    dent = ragged(r, 44, 36, 3.5, 2.5, 12, 0.3)
    c.shade[dent] -= 0.1
    c.shade[dent & ~erode(dent) & (YY < 36)] -= 0.1
    scuffs(c, r, 12, 50, 58, 0.1, 3, 9)
    base = YY >= 59
    c.paint(base, "cove")
    c.shade[base] = 0.5
    c.shade[YY == 59] = 0.85
    c.shade[YY == 60] = 0.65
    c.shade[YY == 58] -= 0.12
    grime(c, 200803, 0.65, 0.2)
    return c.render(dither=0.4, grain=0.18, seed=200804)


@tex("wall_sheet_metal", "Sheet Metal", "wall", "industrial urban postapoc", "metal sheet galvanized screw zinc",
     "structural")
def wall_sheet_metal():
    """Flat galvanised sheets lapped and screwed, each bowed a little, white rust at the laps."""
    r = rng(200900)
    c = Canvas("galv_dull")
    sx, sy = XX % 32, (YY + 8) % 32
    sid = (YY + 8) // 32 * 2 + XX // 32
    bow = r.uniform(-0.08, 0.08, 4)
    c.shade = 0.56 + bow[sid % 4] * np.sin(np.pi * sx / 32) + (fbm(4, 4, 200901, aspect=(0.5, 2)) - 0.5) * 0.08
    c.shade += (fbm(16, 2, 200902) - 0.5) * 0.06
    lap_v, lap_h = sx == 0, sy == 0
    c.shade[lap_v] = 0.82
    c.shade[shift(lap_v, 0, 1)] -= 0.18
    c.shade[lap_h] = 0.84
    c.shade[shift(lap_h, 1, 0)] -= 0.2
    st = np.zeros((S, S))
    for y in range(4, S, 8):
        stamp(c.shade, 2, y, SCREW_HEAD, SCREW_SHADOW)
        stamp(c.shade, 34, y, SCREW_HEAD, SCREW_SHADOW)
        if r.random() < 0.35:
            streak(st, r, 2 + 32 * int(r.integers(0, 2)), y + 2, r.integers(4, 12), strength=0.8, wander=0.05)
    for x in range(6, S, 8):
        if x % 32 in (0, 2):
            continue
        stamp(c.shade, x, 26, SCREW_HEAD, SCREW_SHADOW)
        stamp(c.shade, x, 58, SCREW_HEAD, SCREW_SHADOW)
    for _ in range(3):
        dx, dy = r.uniform(0, S), r.uniform(0, S)
        bump = np.exp(-(wrapd(XX + 0.5, dx) ** 2 + wrapd(YY + 0.5, dy) ** 2) / 10)
        c.shade += relief(-bump, 1.6)
    white_rust = (lap_h | dilate(lap_h)) & (fbm(8, 2, 200903) > 0.55)
    c.paint(white_rust, "galv_white")
    c.paint((st + (BAYER - 0.5) * 0.3 > 0.55), "rust_stain")
    c.shade -= st * 0.12
    scratches(c, r, 8, 0.08)
    grime(c, 200904, 0.6, 0.35)
    return c.render(dither=0.5, grain=0.25, seed=200905)


@tex("wall_brushed_steel", "Brushed Steel", "wall", "scifi industrial urban", "steel brushed metal panel clean silver",
     "structural")
def wall_brushed_steel():
    """Brushed stainless panels with hairline joints and countersunk screws."""
    r = rng(201000)
    c = Canvas("brushed")
    py = YY // 32
    c.shade = 0.58 + (fbm(2, 6, 201001, aspect=(0.25, 8)) - 0.5) * 0.18 + (white(201002) - 0.5) * 0.04
    c.shade += np.where(py == 0, 0.03, -0.02)
    c.shade += np.clip(1 - np.abs(wrapd(2 * XX - YY, 22)) / 16, 0, 1) * 0.08      # soft reflection band
    j = (YY % 32 == 31) | (XX == 63)
    c.shade[j] = 0.12
    c.shade[shift(j, 1, 0) & ~j] += 0.06
    for x, y in ((3, 3), (59, 3), (3, 27), (59, 27), (3, 35), (59, 35), (3, 59), (59, 59)):
        ring = disc(x + 0.5, y + 0.5, 1.6) & ~disc(x + 0.5, y + 0.5, 0.7)
        c.shade[ring] -= 0.1
        c.shade[y, x] += 0.15
    smudge = blob_mask(201003, 0.12, 4, 3) & (YY > 38)
    c.shade[smudge] -= 0.05
    scratches(c, r, 6, 0.07, 4, 10)
    return c.render(dither=0.4, grain=0.15, seed=201004)


@tex("wall_aluminium", "Aluminium Cladding", "wall", "scifi urban industrial", "aluminium metal cladding silver ribbed",
     "structural")
def wall_aluminium():
    """Interlocking extruded aluminium planks with a groove and rib, a little white oxide."""
    r = rng(201100)
    c = Canvas("alu")
    lx = XX % 16
    prof = np.array([0.2, 0.5, 0.72, 0.68, 0.66, 0.64, 0.62, 0.6, 0.58, 0.56, 0.86, 0.72, 0.5, 0.56, 0.54, 0.4])
    c.shade = prof[lx] + (fbm(6, 4, 201101, aspect=(8, 0.25)) - 0.5) * 0.08 + (white(201102) - 0.5) * 0.03
    c.shade += (fbm(4, 3, 201103) - 0.5) * 0.06
    ox = (fbm(8, 3, 201104) + (white(201105) - 0.5) * 0.3 > 0.78)
    c.paint(ox, "galv_white")
    c.shade[ox] += 0.05
    st = rain_streaks(r, 5, 201106, lmin=10, lmax=30, wmax=2)
    c.shade -= st * 0.1
    grime(c, 201107, 0.62, 0.25)
    return c.render(dither=0.4, grain=0.18, seed=201108)


@tex("wall_copper", "Copper Sheeting", "wall", "classic fantasy urban", "copper metal patina green verdigris",
     "structural")
def wall_copper():
    """Standing-seam copper gone brown, with verdigris running down from every seam."""
    r = rng(201200)
    c = Canvas("copper_sheet")
    lx = XX % 16
    pan = (YY // 32 + 0) % 2
    c.shade = 0.52 + (fbm(4, 4, 201201) - 0.5) * 0.2 + (fbm(12, 2, 201202, aspect=(0.5, 2)) - 0.5) * 0.08
    seam = (lx == 0) | (lx == 1)
    c.shade[lx == 0] = 0.85
    c.shade[lx == 1] = 0.6
    c.shade[lx == 2] -= 0.2
    flat = ((YY + pan * 0) % 32 == 0) & ~seam
    flat = ((YY + (XX // 16 % 2) * 16) % 32 == 0) & ~seam
    c.shade[flat] = 0.78
    c.shade[shift(flat, 1, 0) & ~seam] -= 0.16
    dark = (fbm(4, 4, 201203) + (white(201204) - 0.5) * 0.12 > 0.66) & ~seam
    c.paint(dark, "copper_dark")
    st = np.zeros((S, S))
    for x0 in range(0, S, 16):
        for _ in range(3):
            streak(st, r, x0 + int(r.integers(-1, 4)), int(r.integers(0, S)), r.integers(10, 30), width=int(r.integers(1, 3)),
                   strength=r.uniform(0.6, 1.0), wander=0.08)
    st *= 0.5 + 0.5 * fbm(8, 2, 201205, aspect=(2, 0.25))
    green = (st + (fbm(6, 3, 201206) - 0.5) * 0.4 + (BAYER - 0.5) * 0.3 > 0.45) | (seam & (fbm(6, 2, 201207) > 0.55))
    c.paint(green, "verdigris")
    c.shade[green] = (0.5 + (fbm(8, 2, 201208) - 0.5) * 0.3)[green]
    c.shade[seam & green & (lx == 0)] = 0.75
    grime(c, 201209, 0.6, 0.3)
    return c.render(dither=0.5, grain=0.25, seed=201210)


@tex("wall_bronze_aged", "Aged Bronze", "wall", "fantasy ancient medieval", "bronze metal patina green ornate boss",
     "structural")
def wall_bronze_aged():
    """Cast bronze coffers, each with a domed boss; verdigris in the hollows, worn bright on top."""
    r = rng(201300)
    c = Canvas("bronze")
    lx, ly = XX % 32, YY % 32
    rim = (lx < 4) | (ly < 4)
    ed = np.minimum(np.minimum(lx - 4, ly - 4), np.minimum(31 - lx, 31 - ly)).astype(float)
    h = np.where(rim, 1.0, np.clip(ed / 4.0, 0, 1) * 0.4)
    bd = np.hypot(lx - 17.5, ly - 17.5)
    boss = bd < 6.5
    h = np.where(boss, 0.4 + np.sqrt(np.clip(1 - (bd / 6.5) ** 2, 0, 1)) * 0.9, h)
    ring = (bd > 9) & (bd < 10.5)
    h = np.where(ring & ~rim, h + 0.3, h)
    c.shade = 0.5 + h * 0.15 + relief(h, 3.0) + (fbm(8, 3, 201301) - 0.5) * 0.12
    c.shade[rim & ((lx == 1) | (ly == 1))] += 0.08
    for x, y in ((1, 1),):
        pass
    for sx, sy in ((1, 1), (1, 17), (17, 1)):
        for ox in (0, 32):
            for oy in (0, 32):
                stamp(c.shade, sx + ox, sy + oy, DOME_HEAD, DOME_SHADOW)
    hollow = (h < 0.3) & (fbm(6, 3, 201302) + (white(201303) - 0.5) * 0.3 > 0.42)
    c.paint(hollow, "verdigris")
    c.shade[hollow] = (0.45 + (fbm(8, 2, 201304) - 0.5) * 0.3)[hollow]
    worn = (h > 0.95) & (white(201305) < 0.5)
    c.shade[worn] += 0.12
    st = rain_streaks(r, 6, 201306, lmin=6, lmax=18, wmax=2)
    c.paint((st + (BAYER - 0.5) * 0.3 > 0.6) & ~hollow, "verdigris")
    grime(c, 201307, 0.6, 0.3)
    return c.render(dither=0.5, grain=0.25, seed=201308)


@tex("wall_ceramic", "Ceramic Tiles", "wall", "urban horror", "tile ceramic white bathroom kitchen small",
     "structural")
def wall_ceramic():
    """Small white glazed tiles in grey grout, a few cracked or stained."""
    r = rng(201400)
    c = Canvas("glaze_white")
    tid, ux, uy = grid_layout(8, 8)
    face = glaze_tiles(c, tid, ux, uy, 8, 8, 201401, base=0.7)
    c.paint(~face, "grout")
    for k in r.choice(int(tid.max()) + 1, 3, replace=False):
        sel = (tid == k) & face
        ys, xs = np.nonzero(sel)
        if len(xs):
            m = crack(r, xs.mean(), ys.mean(), 8, r.uniform(0, 6.28), 0.5, 0.2) & sel
            draw_crack(c, m, 0.28, 0.04)
    stain = blob_mask(201402, 0.18, 3, 4) & (YY > 30)
    c.shade[stain & face] -= 0.08
    c.paint(stain & ~face, "grout_dirty")
    grime(c, 201403, 0.6, 0.25)
    return c.render(dither=0.35, grain=0.15, seed=201404)


@tex("wall_subway_tile", "Subway Tile", "wall", "urban horror", "tile subway cream glazed band navy station",
     "structural")
def wall_subway_tile():
    """Bevelled cream subway tile with a navy band, grimy grout, a chipped corner or two."""
    r = rng(201500)
    c = Canvas("glaze_cream")
    tid, ux, uy = grid_layout(16, 8, stagger=8)
    face = glaze_tiles(c, tid, ux, uy, 16, 8, 201501, base=0.68, sheen=0.08)
    band = (YY >= 40) & (YY < 48)
    c.paint(band & face, "glaze_navy")
    thin = (YY >= 36) & (YY < 40)
    c.paint(thin & face, "glaze_navy")
    c.paint(~face, "grout_dirty")
    for k in r.choice(int(tid.max()) + 1, 6, replace=False):
        sel = (tid == k) & face
        ys, xs = np.nonzero(sel & ((ux < 2) | (ux > 12)) & ((uy < 2) | (uy > 4)))
        if len(xs):
            i = int(r.integers(0, len(xs)))
            ch = disc(xs[i], ys[i], 1.8) & sel
            c.paint(ch, "adhesive")
            c.shade[ch] = 0.45
    st = rain_streaks(r, 6, 201502, lmin=8, lmax=26)
    c.shade -= st * 0.14
    grime(c, 201503, 0.55, 0.35)
    return c.render(dither=0.35, grain=0.15, seed=201504)


@tex("wall_tile_cracked", "Cracked Tiles", "wall", "horror urban postapoc", "tile white crack broken missing",
     "structural")
def wall_tile_cracked():
    """White 16 px tiles, cracked and fallen away in places, comb-marked adhesive behind."""
    r = rng(201600)
    c = Canvas("glaze_white")
    tid, ux, uy = grid_layout(16, 16)
    face = glaze_tiles(c, tid, ux, uy, 16, 16, 201601, base=0.66, sheen=0.07)
    c.paint(~face, "grout_dirty")
    gone = np.isin(tid, [6, 11])
    c.paint(gone, "adhesive")
    comb = ((XX + YY) % 4 < 2)
    c.shade[gone] = np.where(comb, 0.55, 0.35)[gone] + (fbm(8, 2, 201602) - 0.5)[gone] * 0.2
    c.shade += emboss(~gone, hi=0.0, lo=0.0, cast=0.3, cast_len=2) * gone
    for k in (1, 4, 9, 14, 15):
        sel = (tid == k) & face
        ys, xs = np.nonzero(sel)
        if len(xs):
            for _ in range(2):
                m = crack(r, xs.mean() + r.uniform(-4, 4), ys.mean() + r.uniform(-4, 4), 14, r.uniform(0, 6.28), 0.45, 0.25)
                draw_crack(c, m & sel, 0.3, 0.06)
    half = (tid == 3) & face & (ux + uy > 18)
    c.paint(half, "adhesive")
    c.shade[half] = 0.42
    st = rain_streaks(r, 7, 201603, lmin=10, lmax=28)
    c.shade -= st * 0.16
    c.paint((st + (BAYER - 0.5) * 0.3 > 0.6) & face, "hosp_stain")
    grime(c, 201604, 0.55, 0.35)
    return c.render(dither=0.4, grain=0.2, seed=201605)


@tex("wall_granite", "Polished Granite", "wall", "urban classic", "granite stone polished speckle pink",
     "structural")
def wall_granite():
    """Polished pink-grey granite slabs: black mica and white quartz flecks."""
    r = rng(201700)
    c = Canvas("granite")
    c.shade = 0.58 + (fbm(4, 4, 201701) - 0.5) * 0.1 + (fbm(16, 2, 201702) - 0.5) * 0.18
    w = white(201703)
    cl = fbm(16, 2, 201704)
    dk = (w + cl * 0.6 < 0.42)
    lt = (w - cl * 0.4 > 0.78)
    c.paint(dk, "granite_dk")
    c.paint(lt & ~dk, "granite_lt")
    c.shade[dk] = (0.5 + (white(201705) - 0.5) * 0.6)[dk]
    c.shade[lt & ~dk] = (0.5 + (white(201706) - 0.5) * 0.5)[lt & ~dk]
    seam = (XX == 0) | (YY == 32)
    c.paint(seam, "joint")
    c.shade[seam] = 0.4
    c.shade[shift(seam, 1, 1) & ~seam] += 0.05
    c.shade += np.clip(1 - np.abs(wrapd(XX + YY, 28)) / 6, 0, 1) * 0.08
    return c.render(dither=0.3, grain=0.12, seed=201707)


@tex("wall_limestone", "Limestone Blocks", "wall", "classic medieval ancient", "limestone stone block pale fossil",
     "structural")
def wall_limestone():
    """Pale limestone ashlar with soft arrises and little fossil shells in the stone."""
    r = rng(201800)
    c = Canvas("limestone")
    bid, ux, uy, bw, bh, n = course_layout(r, [16, 16, 16, 16], [24, 28, 32, 36, 40])
    face, ed = block_faces(ux, uy, bw, bh, 1)
    fc = dress_stone(c, r, 201801, bid, n, face, ed, base=0.6, bevel=2.5, tone=0.05, rough=0.2, chip=0.45)
    c.paint(~face, "limestone_dk")
    specks(c, 201802, 0.03, 0.12, fc)
    for _ in range(7):
        fx, fy = r.uniform(0, S), r.uniform(0, S)
        d = np.hypot(wrapd(XX + 0.5, fx), wrapd(YY + 0.5, fy))
        a = np.arctan2(wrapd(YY + 0.5, fy), wrapd(XX + 0.5, fx))
        shell = (d < 2.6) & (np.abs(np.sin(a * 2 + d * 2.2)) < 0.45) & fc
        c.paint(shell, "fossil")
        c.shade[shell] = 0.5
    st = rain_streaks(r, 7, 201803, lmin=8, lmax=26)
    c.shade -= st * 0.16
    grime(c, 201804, 0.58, 0.35)
    return c.render(dither=0.5, grain=0.3, seed=201805)


@tex("wall_sandstone", "Sandstone Blocks", "wall", "ancient fantasy nature", "sandstone stone block orange desert",
     "structural")
def wall_sandstone():
    """Warm sandstone blocks with cross-bedded layers and wind-carved pits."""
    r = rng(201900)
    c = Canvas("sandstone")
    bid, ux, uy, bw, bh, n = course_layout(r, [12, 20, 12, 20], [20, 24, 30, 36])
    face, ed = block_faces(ux, uy, bw, bh, 1)
    fc = dress_stone(c, r, 201901, bid, n, face, ed, base=0.55, bevel=3.0, tone=0.06, rough=0.25, chip=0.6)
    ph = rng(201902).uniform(0, 6.28, n)
    slope = rng(201903).uniform(-0.6, 0.6, n)
    bed = np.sin(2 * np.pi * (YY + slope[bid] * XX) / 4.0 + ph[bid] + fbm(4, 3, 201904) * 3)
    c.shade += np.where(fc, bed * 0.04, 0)
    pits = (fbm(16, 2, 201905) + (white(201906) - 0.5) * 0.3 > 0.88) & fc
    c.paint(pits, "sandstone_dk")
    c.shade[pits] = 0.5
    c.shade[shift(pits, 1, 1) & ~pits & fc] += 0.08
    c.paint(~face, "sandstone_dk")
    grime(c, 201907, 0.6, 0.3)
    return c.render(dither=0.5, grain=0.3, seed=201908)


@tex("wall_slate", "Stacked Slate", "wall", "nature medieval fantasy", "slate stone stacked dark grey dry",
     "structural")
def wall_slate():
    """Dry-stacked slate: thin dark slabs in deep shadow gaps, a few rust-brown ones."""
    r = rng(202000)
    c = Canvas("void")
    hs = []
    while sum(hs) < S:
        hs.append(int(r.integers(3, 7)))
    hs[-1] -= sum(hs) - S
    if hs[-1] < 2:
        hs[-2] += hs.pop()
    bid, ux, uy, bw, bh, n = course_layout(r, hs, [8, 10, 12, 16, 20, 24])
    face = (uy < bh - 1) & (ux < bw - 1) & ~((ux == 0) & (uy == 0))
    kind = r.random(n)
    c.paint(face, "slate")
    c.paint(face & (kind < 0.15)[bid], "slate_rust")
    c.paint(face & (kind > 0.88)[bid], "slate_green")
    t = r.normal(0, 0.07, n)
    c.shade = np.where(face, 0.52 + t[bid] + (fbm(16, 2, 202001, aspect=(0.3, 3)) - 0.5) * 0.2, 0.3)
    c.shade[face & (uy == 0)] += 0.2
    c.shade[face & (uy == bh - 2)] -= 0.12
    c.shade += emboss(face, hi=0.0, lo=0.1, cast=0.3) * ~face
    grime(c, 202002, 0.6, 0.3)
    return c.render(dither=0.5, grain=0.3, seed=202003)


@tex("wall_marble_dark", "Green Marble", "wall", "classic fantasy urban", "marble green dark polished vein",
     "structural")
def wall_marble_dark():
    """Dark green marble slabs crossed by a net of pale veins."""
    c = Canvas("marble_dk")
    c.shade = 0.5 + (fbm(3, 5, 202101) - 0.5) * 0.3
    v1, h1 = marble(202102, 1, 2, 5.0, 0.42)
    v2, h2 = marble(202104, 2, -1, 6.0, 0.62)
    c.shade += (h1 + h2) * 0.12
    vein = v1 | v2
    c.paint(vein, "marble_dkv")
    c.shade[vein] = (0.5 + (fbm(6, 2, 202106) - 0.5) * 0.6)[vein]
    seam = (XX == 0) | (YY == 0)
    c.paint(seam, "marble_seam")
    c.shade[seam] = 0.2
    c.shade += np.clip(1 - np.abs(wrapd(XX + YY, 30)) / 7, 0, 1) * 0.1
    return c.render(dither=0.4, grain=0.12, seed=202107)


@tex("wall_clapboard", "Painted Siding", "wall", "urban horror nature", "wood siding paint white clapboard peeling house",
     "structural")
def wall_clapboard():
    """White-painted lapped weatherboards, paint flaking to grey wood, rusty nails."""
    r = rng(202200)
    c = Canvas("siding")
    ly = YY % 8
    row = YY // 8
    c.shade = 0.64 + (ly / 8.0) * 0.12 + (fbm(8, 3, 202201, aspect=(4, 0.25)) - 0.5) * 0.06
    c.shade[ly == 7] = 0.86
    c.shade[ly == 0] = 0.18
    c.shade[ly == 1] -= 0.12
    g = wood_grain(202202, YY, 30, 6.0)
    under = 0.5 + (g - 0.5) * 0.3 + (white(202203) - 0.5) * 0.1
    bias = np.where(row % 3 == 1, 0.08, 0.0)
    p = (fbm(4, 5, 202204, aspect=(2, 0.5)) + (white(202205) - 0.5) * 0.12 + bias) > 0.76
    p = keep_big(erode(dilate(p)), 1) & (ly > 0) & (ly < 7)
    c.paint(p, "wood_grey")
    c.shade[p] = under[p]
    c.shade += emboss(~p, hi=0.12, lo=0.0, cast=0.18) * dilate(p) * (ly > 0)
    st = np.zeros((S, S))
    for y in range(4, S, 8):
        for x in (int(r.integers(0, 10)), int(r.integers(30, 42))):
            c.mat[y, x] = mat(c, "rust")
            c.shade[y, x] = 0.4
            if r.random() < 0.6:
                streak(st, r, x, y + 1, r.integers(3, 7), strength=0.8, wander=0.0)
    c.paint((st > 0.3), "rust_stain")
    grime(c, 202206, 0.6, 0.3)
    return c.render(dither=0.45, grain=0.2, seed=202207)


@tex("wall_barnwood", "Weathered Boards", "wall", "nature horror hunting", "wood weathered grey barn boards batten old",
     "structural")
def wall_barnwood():
    """Sun-silvered board-and-batten, split along the grain, nails bleeding rust."""
    r = rng(202300)
    c = Canvas("barn")
    bx = (XX + 2) % 16
    batten = bx < 4
    board = (XX + 2) // 16
    tone = r.normal(0, 0.06, 5)
    g = wood_grain(202301, XX, 20, 10.0)
    c.shade = 0.58 + tone[board % 5] + (g - 0.5) * 0.18 + (fbm(8, 3, 202302, aspect=(4, 0.25)) - 0.5) * 0.14
    c.shade[batten] = (0.62 + (wood_grain(202303, XX, 30, 6.0) - 0.5) * 0.14 + (fbm(8, 3, 202304, aspect=(4, 0.25)) - 0.5) * 0.12)[batten]
    c.shade[bx == 0] += 0.14
    c.shade[bx == 3] -= 0.2
    c.shade[bx == 4] -= 0.22
    c.shade[bx == 5] -= 0.08
    for _ in range(6):
        x0 = int(r.integers(0, S))
        if (x0 + 2) % 16 < 5:
            continue
        y0, L = int(r.integers(0, S)), int(r.integers(8, 22))
        sp = rect(x0, y0, 1, L)
        c.shade[sp] = 0.12
        c.shade[shift(sp, 0, 1)] += 0.06
    st = np.zeros((S, S))
    for x in range(-2, S, 16):
        for y in (10, 42):
            stamp(c.shade, x + 1, y, {(0, 0): 0.3, (1, 0): 0.22}, {(0, 1): -0.1})
            c.paint(rect(x + 1, y, 2, 1), "rust")
            streak(st, r, x + 1, y + 1, r.integers(3, 9), width=2, strength=0.8, wander=0.0)
    c.paint(st > 0.3, "rust_stain")
    lich = (fbm(8, 3, 202305) + (white(202306) - 0.5) * 0.2 > 0.8)
    c.paint(lich, "lichen")
    grime(c, 202307, 0.6, 0.35)
    return c.render(dither=0.5, grain=0.3, seed=202308)


@tex("wall_glass", "Glass Curtain Wall", "wall", "urban scifi", "glass window office reflection blue modern",
     "structural")
def wall_glass():
    """Tinted glass panes in dark mullions, reflecting sky, clouds and the tower opposite."""
    r = rng(202400)
    c = Canvas("sky_refl")
    lx, ly = XX % 32, YY % 32
    frame = (lx < 3) | (ly < 3)
    pane = ~frame
    sky = 0.75 - (YY % 32) / 32 * 0.35 + (fbm(3, 3, 202401, aspect=(2, 0.5)) - 0.5) * 0.25
    tower = ((XX + 9) % 32 < 13) & ((YY % 32) > 12)
    sky = np.where(tower, 0.32 + ((XX + 9) % 32 % 3 == 0) * 0.06 + ((YY % 32) % 4 == 0) * 0.05, sky)
    pid = (YY // 32) * 2 + XX // 32
    sky += np.array([0.0, -0.06, -0.03, 0.04])[pid]
    c.shade = sky
    glint = pane & (((XX - YY * 1.0) % 32 < 2) | ((XX - YY * 1.0) % 32 == 4))
    c.shade[glint] += 0.14
    c.paint(frame, "mullion")
    c.shade[frame] = 0.45
    c.shade[frame & ((lx == 0) | (ly == 0))] = 0.7
    c.shade[frame & ((lx == 2) | (ly == 2))] = 0.25
    c.shade += emboss(frame, hi=0.0, lo=0.0, cast=0.12) * pane
    dirt = (fbm(6, 3, 202402) > 0.66) & pane & (ly > 20)
    c.shade[dirt] -= 0.05
    return c.render(dither=0.45, grain=0.12, seed=202403)


@tex("wall_glass_wired", "Wired Glass", "wall", "urban industrial horror", "glass wired reinforced mesh window safety",
     "structural")
def wall_glass_wired():
    """Green-tinted safety glass with a square wire mesh, in a painted steel frame."""
    r = rng(202500)
    c = Canvas("wired_glass")
    lx, ly = XX % 32, YY % 64
    frame = (lx < 3) | (ly < 3) | (ly >= 61)
    pane = ~frame
    c.shade = 0.5 + (fbm(3, 4, 202501) - 0.5) * 0.2 - ly / 64 * 0.12
    c.shade += np.clip(1 - np.abs(wrapd(XX - YY, 20)) / 5, 0, 1) * 0.16
    wire = pane & (((XX - 3) % 6 == 0) | ((YY - 3) % 6 == 0))
    c.paint(wire, "wire")
    c.shade[wire] = 0.55
    c.shade[wire & ((XX - 3) % 6 == 0) & ((YY - 3) % 6 == 0)] = 0.75
    c.paint(frame, "frame_paint")
    c.shade[frame] = 0.55
    c.shade[frame & ((lx == 0) | (ly == 0))] = 0.8
    c.shade[frame & ((lx == 2) | (ly == 2) | (ly == 61))] = 0.25
    m = crack(r, 44, 20, 22, 2.2, 0.5, 0.2) & pane
    c.shade[m] += 0.25
    grime(c, 202502, 0.6, 0.3)
    return c.render(dither=0.45, grain=0.15, seed=202503)


@tex("wall_bullet", "Bullet-Marked Concrete", "wall", "military urban postapoc", "concrete bullet holes damage battle",
     "structural")
def wall_bullet():
    """A concrete wall raked by gunfire: a burst of strikes, chips and soot."""
    r = rng(202600)
    c = Canvas("concrete")
    plain_noise(c, 202601, 0.52, 0.28, 0.09)
    specks(c, 202602, 0.012, 0.2)
    st = rain_streaks(r, 6, 202603, lmin=10, lmax=26)
    c.shade -= st * 0.18
    pts = [(14, 22), (19, 18), (23, 26), (29, 21), (34, 30), (41, 24), (46, 33), (52, 27), (8, 44), (38, 48),
           (57, 12), (26, 54)]
    for x, y in pts:
        bullet_hole(c, r, x + r.uniform(-1, 1), y + r.uniform(-1, 1), under="conc_patch", size=r.uniform(0.85, 1.2))
    for _ in range(18):
        x, y = r.uniform(0, S), r.uniform(0, S)
        pk = disc(x, y, 0.8)
        c.shade[pk] -= 0.2
    grime(c, 202604, 0.55, 0.4)
    return c.render(dither=0.55, grain=0.4, seed=202605)


# ---- structural floors and ceilings

@tex("floor_concrete_cracked", "Cracked Concrete Floor", "floor", "urban industrial postapoc", "concrete crack weeds grey slab",
     "structural")
def floor_concrete_cracked():
    """Saw-cut slabs heaved and cracked, weeds coming up through the joints."""
    r = rng(202700)
    c = Canvas("floor_conc")
    plain_noise(c, 202701, 0.52, 0.26, 0.09)
    specks(c, 202702, 0.015, 0.2)
    joint = (XX == 0) | (YY == 0)
    c.shade[joint] = 0.18
    c.shade[shift(joint, 1, 1) & ~joint] += 0.06
    cr = np.zeros((S, S), bool)
    for x, y, a in ((10, 12, 0.5), (40, 50, 2.6), (50, 8, 1.8)):
        t, w = long_crack(r, x, y, 40, a, 0.4)
        cr |= w
    c.shade[cr] = 0.12
    c.shade[shift(cr, 1, 0) & ~cr] += 0.08
    heave = (XX > 32) & (YY > 32)
    c.shade[heave] += 0.05
    weed_base = (cr | joint) & (fbm(6, 3, 202703) > 0.62)
    weeds = dilate(weed_base) & (white(202704) < 0.6)
    c.paint(weeds, "grass")
    c.shade[weeds] = (0.45 + white(202705) * 0.4)[weeds]
    st = blob_mask(202706, 0.12, 3, 4)
    c.shade[st] -= 0.08
    c.shade[tide_ring(st)] -= 0.08
    grime(c, 202707, 0.55, 0.45)
    return c.render(dither=0.55, grain=0.4, seed=202708)


@tex("floor_tile_blood", "Bloodstained Floor Tiles", "floor", "horror", "tile blood white hospital stain gore",
     "structural")
def floor_tile_blood():
    """White floor tiles with a dragged blood trail and bloody footprints."""
    r = rng(202800)
    c = Canvas("tile_white")
    tid, ux, uy = grid_layout(16, 16)
    face = glaze_tiles(c, tid, ux, uy, 16, 16, 202801, base=0.62, sheen=0.04)
    c.paint(~face, "grout_dirty")
    pool = blood_splat(c, r, 22, 20, 7, 202802, drips=0, droplets=10)
    drag = np.zeros((S, S))
    for k in range(3):
        ys, xs = line_pts(22 + k * 2 - 2, 24, 50 + k * 2, 62)
        drag[ys, xs] = 1
    drag = (dilate(drag > 0) & (fbm(8, 2, 202803) + (white(202804) - 0.5) * 0.4 > 0.4))
    c.paint(drag, "blood_dry")
    c.shade[drag] = (0.5 + (fbm(8, 2, 202805) - 0.5) * 0.3)[drag]
    for fx, fy in ((44, 6), (52, 14), (44, 22)):
        fp = Pen().ellipse(fx - 2, fy - 3.5, fx + 2, fy + 1.5).ellipse(fx - 1.6, fy + 2.4, fx + 1.6, fy + 4.6).mask()
        fp &= white(202806 + fx) < 0.8
        c.paint(fp, "blood_dry")
        c.shade[fp] = 0.45
    c.shade[pool & ~face] -= 0.08
    grime(c, 202809, 0.58, 0.3)
    return c.render(dither=0.4, grain=0.2, seed=202810)


@tex("floor_hex_tile", "Hexagon Tiles", "floor", "urban horror", "tile hexagon white bathroom small",
     "structural")
def floor_hex_tile():
    """Small white hexagon tiles with dark grout, the odd black one, grime in the joints."""
    r = rng(202900)
    c = Canvas("tile_white")
    cid, dd = hex_cells(8)
    face = dd > 0.7
    t = r.normal(0, 0.04, int(cid.max()) + 1)
    c.shade = np.where(face, 0.66 + t[cid], 0.4) + (fbm(8, 2, 202901) - 0.5) * 0.06
    c.shade += emboss(face, hi=0.1, lo=0.12) * face
    black = np.isin(cid, r.choice(int(cid.max()) + 1, 7, replace=False))
    c.paint(black & face, "tile_black")
    c.paint(~face, "grout_dirty")
    stain = blob_mask(202902, 0.25, 3, 4)
    c.shade[stain] -= 0.06
    grime(c, 202903, 0.55, 0.35)
    return c.render(dither=0.4, grain=0.2, seed=202904)


@tex("floor_slate", "Slate Flagstones", "floor", "medieval fantasy urban nature", "slate stone flagstone dark floor",
     "structural")
def floor_slate():
    """Rectangular riven slate flags in green, grey and rust, set in dark grout."""
    r = rng(203000)
    c = Canvas("slate")
    bid, ux, uy, bw, bh, n = course_layout(r, [16, 21, 11, 16], [14, 18, 22, 26, 30])
    face, ed = block_faces(ux, uy, bw, bh, 1)
    kind = r.random(n)
    c.paint(face & (kind < 0.25)[bid], "slate_rust")
    c.paint(face & (kind > 0.75)[bid], "slate_green")
    t = r.normal(0, 0.06, n)
    riven = fbm(6, 4, 203001, aspect=(1, 0.4))
    h = np.where(face, riven * 0.8 + np.sqrt(np.clip(ed / 1.5, 0, 1)) * 0.4, -0.3)
    c.shade = np.where(face, 0.5 + t[bid], 0.3) + relief(h, 1.4) + (riven - 0.5) * 0.12
    c.paint(~face, "mortar_dark")
    grime(c, 203002, 0.58, 0.3)
    return c.render(dither=0.5, grain=0.3, seed=203003)


@tex("floor_sandstone", "Sandstone Paving", "floor", "ancient fantasy", "sandstone paving stone floor warm worn",
     "structural")
def floor_sandstone():
    """Worn sandstone pavers in running bond with sand-filled joints, hollowed by feet."""
    r = rng(203100)
    c = Canvas("sandstone")
    bid, ux, uy, bw, bh, n = course_layout(r, [16, 16, 16, 16], [32], offsets=[0, 16, 0, 16])
    face, ed = block_faces(ux, uy, bw, bh, 2)
    fc = dress_stone(c, r, 203101, bid, n, face, ed, base=0.56, bevel=4.0, tone=0.06, rough=0.2, chip=0.5, k=0.8)
    hollow = np.exp(-(((ux - bw / 2) / (bw * 0.4)) ** 2 + ((uy - bh / 2) / (bh * 0.4)) ** 2))
    c.shade += np.where(fc, relief(-hollow, 1.0) + hollow * 0.05, 0)
    c.paint(~face, "sand")
    c.shade[~face] = (0.45 + (white(203102) - 0.5) * 0.3)[~face]
    grime(c, 203103, 0.6, 0.3)
    return c.render(dither=0.5, grain=0.3, seed=203104)


@tex("ceil_concrete_cracked", "Cracked Concrete Ceiling", "ceiling", "urban industrial horror postapoc",
     "concrete crack ceiling rebar leak", "structural")
def ceil_concrete_cracked():
    """A dark slab soffit: cracks, a strip of exposed rebar, lime drips at the leaks."""
    r = rng(203200)
    c = Canvas("conc_dark")
    plain_noise(c, 203201, 0.5, 0.26, 0.08)
    specks(c, 203202, 0.015, 0.2)
    spall = ragged(r, 34, 40, 9, 2.8, 16, 0.35)
    c.shade[spall] = (0.32 + (white(203203) - 0.5) * 0.25)[spall]
    c.shade += emboss(~spall, hi=0.0, lo=0.0, cast=0.28, cast_len=2) * spall
    bar = spall & ((YY == 40) | (YY == 41)) & erode(spall)
    c.paint(bar, "rebar")
    c.shade[bar] = np.where(YY == 40, 0.62, 0.35)[bar]
    t, w = long_crack(r, 4, 10, 70, 0.15, 0.3)
    c.shade[w] = 0.08
    lime = (dilate(w) | tide_ring(spall)) & (fbm(6, 3, 203204) > 0.55)
    c.paint(lime, "efflor")
    c.shade[lime] = 0.6
    for x, y in ((20, 11), (44, 13), (36, 44)):
        c.mat[y, x] = mat(c, "efflor")
        c.shade[y, x] = 0.9
    wet = blob_mask(203205, 0.2, 3, 4)
    c.shade[wet] -= 0.06
    c.shade[tide_ring(wet)] -= 0.1
    grime(c, 203206, 0.55, 0.35)
    return c.render(dither=0.55, grain=0.4, seed=203207)


@tex("ceil_popcorn", "Popcorn Ceiling", "ceiling", "urban horror", "ceiling plaster stipple textured stain apartment",
     "structural")
def ceil_popcorn():
    """Stippled 'popcorn' plaster gone yellow, with a brown water ring."""
    r = rng(203300)
    c = Canvas("popcorn")
    bumps = fbm(16, 2, 203301) + (white(203302) - 0.5) * 0.6
    c.shade = 0.62 + (fbm(4, 4, 203303) - 0.5) * 0.1 + relief(bumps, 0.9) + (bumps - 0.5) * 0.08
    ring = disc(40, 26, 13) & blob_mask(203304, 0.6, 3, 3)
    c.paint(ring, "ceil_stain")
    c.shade[ring] -= 0.04
    c.shade[tide_ring(ring)] -= 0.16
    c.shade[dilate(tide_ring(ring)) & ~ring] -= 0.05
    grime(c, 203305, 0.6, 0.25)
    return c.render(dither=0.4, grain=0.3, seed=203306)


@tex("ceil_plaster_damaged", "Fallen Plaster Ceiling", "ceiling", "horror urban postapoc", "ceiling plaster lath damage hole old",
     "structural")
def ceil_plaster_damaged():
    """Old plaster ceiling fallen in a patch, showing the wooden lath and a joist above."""
    r = rng(203400)
    c = Canvas("plaster")
    c.shade = 0.62 + (fbm(4, 4, 203401) - 0.5) * 0.14 + relief(fbm(8, 3, 203402), 0.6)
    hole = ragged(r, 30, 30, 20, 14, 20, 0.35)
    inner = hole
    ly = YY % 5
    lath = inner & (ly < 3)
    gap = inner & ~lath
    c.paint(gap, "void")
    c.shade[gap] = (0.25 + (np.abs(wrapd(XX, 34)) < 4) * 0.15)[gap]
    joist = gap & (np.abs(wrapd(XX + 0.5, 34)) < 4)
    c.paint(joist, "beam")
    c.shade[joist] = (0.5 + (wood_grain(203403, YY, 20, 6.0) - 0.5) * 0.2)[joist]
    c.paint(lath, "lath")
    c.shade[lath] = (np.array([0.7, 0.55, 0.35])[np.clip(ly, 0, 2)] + (fbm(8, 2, 203404, aspect=(4, 0.25)) - 0.5) * 0.2)[lath]
    broken = ~hole & dilate(dilate(hole)) & (white(203405) < 0.6)
    c.paint(broken, "plaster_core")
    c.shade[broken] = 0.5
    c.shade += emboss(~hole, hi=0.18, lo=0.0, cast=0.3, cast_len=2) * hole
    stain = dilate(dilate(dilate(hole))) & ~hole & (fbm(6, 3, 203406) > 0.4)
    c.paint(stain & ~broken, "ceil_stain")
    for x, y in ((12, 50), (52, 8)):
        cr = crack(r, x, y, 16, r.uniform(0, 6.28), 0.4, 0.15) & ~hole
        draw_crack(c, cr, 0.25, 0.05)
    grime(c, 203407, 0.6, 0.3)
    return c.render(dither=0.5, grain=0.3, seed=203408)


@tex("ceil_rust", "Rusted Metal Ceiling", "ceiling", "industrial horror postapoc", "rust metal ceiling deck corroded holes",
     "structural")
def ceil_rust():
    """Corroded trapezoidal steel decking, rusted through in places to the dark above."""
    r = rng(203500)
    c = Canvas("deck_rust")
    lx = XX % 16
    prof = np.array([0.3, 0.3, 0.3, 0.35, 0.7, 0.62, 0.58, 0.56, 0.54, 0.52, 0.5, 0.2, 0.25, 0.3, 0.3, 0.3])
    c.shade = prof[lx] + (fbm(4, 4, 203501) - 0.5) * 0.2 + (fbm(12, 2, 203502) - 0.5) * 0.12
    flaky = fbm(8, 3, 203503) + (white(203504) - 0.5) * 0.3
    c.paint(flaky > 0.6, "rust_orange")
    c.shade += relief(flaky, 1.2)
    holes = (fbm(5, 4, 203505) + (white(203506) - 0.5) * 0.1 > 0.8)
    holes = keep_big(erode(dilate(holes)), 1)
    c.paint(holes, "void")
    c.shade[holes] = 0.1
    c.shade += emboss(~holes, hi=0.0, lo=0.0, cast=0.0) + (dilate(holes) & ~holes) * -0.15
    for y in (8, 40):
        for x in range(4, S, 16):
            stamp(c.shade, x, y, RIVET_HEAD, RIVET_SHADOW)
    grime(c, 203507, 0.55, 0.4)
    return c.render(dither=0.55, grain=0.35, seed=203508)


# ---------------------------------------------------------------------------
# Doors for every style (category door: the Door tool's leaf, frame included)
# ---------------------------------------------------------------------------

PAL.update({
    "door_red":     ramp("2a0e0c 461612 621e18 7c2a20 923628 a2442f", 7),
    "veneer":       ramp("4a3018 6a4624 8a5e32 a47642 b88c54 c69e66", 8),
    "walnut":       ramp("1a0e08 2a170c 3c2214 4e2e1c 603a24 70462c", 7),
    "door_blue":    ramp("2a3440 3e4a58 546272 6c7a8a 8492a0 98a6b2", 8),
    "garage_white": ramp("5a5850 7a776e 989589 b0ad9f c2bfb0 cecbbc", 8),
    "iron_black":   ramp("0e0e0f 18181a 232326 2e2e32 3a3a3f 48484e 58585e", 8),
    "oak_dark":     ramp("1e130a 2e1d10 402916 523520 64422a 745033 845e3c", 9),
    "navy_grey":    ramp("1e2428 2e363c 404a52 546068 68767e 7c8a92", 8),
    "safety_orange": ramp("3e1606 662408 8e360c b04a14 c8622a d47c44", 7),
    "exit_green":   ramp("0a2a14 104420 186630 228a42 40b060 7cd896", 7),
    "portal":       ramp("1a0a2e 2e1250 4a1e7a 6a2ea6 8e4ccc b47ce6 dcb4f6", 9),
    "barn_red":     ramp("2a0c08 46140e 641c14 80281c 963426 a44430", 7),
    "trim_white":   ramp("5c5a54 7c7a72 9c9990 b6b3a8 c6c3b8", 6),
    "rubber_seal":       ramp("0c0c0c 161616 202020 2a2a2a 363636", 5),
    "rune_red":     ramp("3a0806 6a100a 9e1c10 d43a1c f6784a ffb88a", 7),
    "lobby":        ramp("10161a 1a2228 26323a 34444e 465a66", 6),
    "door_yellow":  ramp("4a3a0e 6e5814 927620 ae902c c2a440 ceb458", 7),
})


def door_jamb(c, name, w=3, top=True, seed=1):
    """Door frame on the left, right and (optionally) top edge, casting a shadow onto the leaf."""
    m = (XX < w) | (XX >= S - w)
    if top:
        m |= YY < w
    c.paint(m, name)
    c.shade[m] = (0.52 + (fbm(8, 2, seed) - 0.5) * 0.1)[m]
    c.shade[m & ((XX == 0) | (XX == S - w))] += 0.22
    if top:
        c.shade[m & (YY == 0)] += 0.22
        c.shade[m & (YY == w - 1) & (XX >= w) & (XX < S - w)] -= 0.2
    c.shade[m & ((XX == w - 1) | (XX == S - 1))] -= 0.2
    c.shade += emboss(m, 0, 0, cast=0.25, cast_len=2) * ~m
    return m


def fielded(c, x0, y0, x1, y1, bev=3, depth=1.0):
    """Raised-and-fielded panel between (x0, y0) and (x1, y1), lit from the top-left."""
    pan = rect(x0, y0, x1 - x0, y1 - y0)
    field = rect(x0 + bev, y0 + bev, x1 - x0 - 2 * bev, y1 - y0 - 2 * bev)
    b = pan & ~field
    lx, ly = XX - x0, YY - y0
    w, h = x1 - x0 - 1, y1 - y0 - 1
    tl = np.minimum(lx, ly) < np.minimum(w - lx, h - ly)
    c.shade[b & tl] += 0.12 * depth
    c.shade[b & ~tl] -= 0.14 * depth
    c.shade += emboss(field, hi=0.16 * depth, lo=0.18 * depth) * field
    c.shade[pan & ((lx == 0) | (ly == 0))] -= 0.12 * depth
    return pan


def strap(c, x0, y0, w, h, name="iron_black", rivet_step=8, seed=7):
    """A flat iron strap with dome rivets along it."""
    m = rect(x0, y0, w, h)
    c.paint(m, name)
    c.shade[m] = (0.5 + (fbm(8, 2, seed) - 0.5) * 0.2 + (white(seed + 1) - 0.5) * 0.08)[m]
    c.shade += emboss(m, hi=0.2, lo=0.2, cast=0.3, cast_len=2)
    if rivet_step:
        for x in range(x0 + 2, x0 + w - 2, rivet_step):
            stamp(c.shade, x, y0 + h // 2 - 1, DOME_HEAD, DOME_SHADOW)
    return m


def glass(c, m, seed, name="glass", base=0.3, period=24):
    """A dark glass pane with soft diagonal reflections, set back in its frame."""
    c.paint(m, name)
    c.shade[m] = (base + (fbm(3, 3, seed) - 0.5) * 0.12)[m]
    gl = m & (((XX - YY) % period < 2) | ((XX - YY) % period == 4))
    c.shade[gl] += 0.25
    inset(c, m, 0.22, 0.0)
    return m


def lever(c, x, y, name="chrome", length=6, left=True):
    """A lever handle on a round rose, pointing left (or right)."""
    rose = disc(x + 0.5, y + 1, 2.2)
    bar = rect(x - length + 1 if left else x, y, length, 2)
    m = rose | bar
    c.paint(m, name)
    c.shade[m] = 0.55
    c.shade[bar & (YY == y)] = 0.85
    c.shade[rose & ~bar] = (0.6 - (wrapd(XX, x) + wrapd(YY, y)) * 0.08)[rose & ~bar]
    c.shade[shift(m, 1, 1) & ~m] -= 0.22
    return m


def plank_leaf(c, r, seed, region, n, x0=0, x1=S, name="oak_dark", tone=0.06, vertical=True):
    """Vertical (or horizontal) planks across `region`, grain and dark joints."""
    coord = XX if vertical else YY
    w = (x1 - x0) / n
    pid = np.clip(((coord - x0) // w).astype(int), 0, n - 1)
    lx = (coord - x0) - pid * w
    t = r.normal(0, tone, n)
    ph = r.uniform(0, 6.28, n)
    g = wood_grain(seed, coord, 22, 9.0, ph[pid])
    asp = (4, 0.25) if vertical else (0.25, 4)
    sh = 0.52 + t[pid] + (g - 0.5) * 0.16 + (fbm(8, 3, seed + 1, aspect=asp) - 0.5) * 0.14
    c.paint(region, name)
    c.shade[region] = sh[region]
    gap = region & (lx < 1)
    c.shade[gap] = 0.12
    c.shade[region & (lx >= 1) & (lx < 2)] += 0.08
    c.shade[region & (lx >= w - 1)] -= 0.08
    return pid, gap


def sign_plate(c, x, y, w, h, name, shade=0.7):
    m = rect(x, y, w, h)
    c.paint(m, name)
    c.shade[m] = shade
    c.shade += emboss(m, hi=0.15, lo=0.2, cast=0.2)
    return m


@tex("door_wood_double", "Double Wood Door", "door", "classic urban medieval", "wood door double brown brass panel",
     "doors")
def door_wood_double():
    """Two oak leaves meeting in the middle, two fielded panels each, brass pull bars."""
    r = rng(210100)
    c = Canvas("wood_door")
    gv = wood_grain(210101, XX, 22, 8.0)
    gh = wood_grain(210102, YY, 22, 8.0)
    c.shade = 0.5 + (fbm(8, 3, 210103, aspect=(4, 0.25)) - 0.5) * 0.12 + (gv - 0.5) * 0.14
    rail = (YY < 6) | ((YY >= 30) & (YY < 35)) | (YY >= 57)
    c.shade[rail] = (0.5 + (fbm(8, 3, 210104, aspect=(0.25, 4)) - 0.5) * 0.12 + (gh - 0.5) * 0.14)[rail]
    for x0, x1 in ((5, 26), (37, 58)):
        for y0, y1 in ((6, 30), (35, 57)):
            fielded(c, x0, y0, x1, y1, 3)
    gap = (XX == 31) | (XX == 32) | (XX == 63)
    c.paint(gap, "wood_gap")
    c.shade[gap] = 0.2
    for x in (28, 34):
        bar = rect(x, 24, 2, 18)
        c.paint(bar, "brass")
        c.shade[bar] = np.where(XX == x, 0.85, 0.55)[bar]
        c.shade[shift(bar, 1, 1) & ~bar] -= 0.2
    scuffs(c, r, 10, 57, 63, 0.16)
    grime(c, 210105, 0.6, 0.3)
    return c.render(dither=0.5, grain=0.25, seed=210106)


@tex("door_apartment", "Apartment Door", "door", "urban horror", "door apartment red paint number peephole",
     "doors")
def door_apartment():
    """Maroon painted flush door: number plate, spy hole, deadbolt and lever, a brass kick plate."""
    r = rng(210200)
    c = Canvas("door_red")
    c.shade = 0.56 + (fbm(4, 4, 210201) - 0.5) * 0.1 + (fbm(16, 2, 210202, aspect=(0.5, 2)) - 0.5) * 0.04
    for y0, y1 in ((8, 28), (34, 52)):
        mo = rect(10, y0, 44, y1 - y0) & ~rect(12, y0 + 2, 40, y1 - y0 - 4)
        c.shade[mo & ((XX < 12) | (YY < y0 + 2))] += 0.1
        c.shade[mo & ~((XX < 12) | (YY < y0 + 2))] -= 0.1
    door_jamb(c, "trim_white", 3, True, 210203)
    plate = sign_plate(c, 26, 4, 12, 5, "brass", 0.6)
    digits = (rect(28, 5, 2, 3) | rect(31, 5, 1, 3) | rect(34, 5, 2, 3)) & plate
    c.shade[digits] = 0.2
    eye = disc(32, 13, 1.4)
    c.paint(eye, "brass")
    c.shade[eye] = 0.75
    c.shade[13, 32] = 0.1
    bolt = disc(53.5, 28, 2.2)
    c.paint(bolt, "brass")
    c.shade[bolt] = 0.6
    c.shade[28, 52:56] = 0.25
    lever(c, 53, 34, "brass")
    kick = rect(3, 54, 58, 7)
    c.paint(kick, "brass")
    c.shade[kick] = (0.55 + (fbm(2, 6, 210204, aspect=(0.25, 8)) - 0.5) * 0.2)[kick]
    c.shade += emboss(kick, 0.18, 0.2, 0.2)
    scratches(c, r, 8, 0.12, 3, 8, mask=kick)
    scuffs(c, r, 8, 48, 54, 0.14)
    grime(c, 210205, 0.6, 0.3)
    return c.render(dither=0.45, grain=0.2, seed=210206)


@tex("door_office", "Office Door", "door", "urban", "door office wood veneer glass strip lever",
     "doors")
def door_office():
    """Light oak veneer flush door with a tall glass strip, in a grey steel frame."""
    r = rng(210300)
    c = Canvas("veneer")
    g = wood_grain(210301, XX, 14, 12.0)
    c.shade = 0.6 + (g - 0.5) * 0.1 + (fbm(8, 3, 210302, aspect=(4, 0.25)) - 0.5) * 0.1
    door_jamb(c, "mullion", 3, True, 210303)
    win = rect(40, 9, 7, 30)
    trim = dilate(win) & ~win
    c.paint(trim, "mullion")
    c.shade[trim] = 0.5
    c.shade += emboss(trim, 0.15, 0.15) * trim
    glass(c, win, 210304, "glass", 0.35, 18)
    lever(c, 54, 33, "chrome")
    c.shade[33, 54] += 0.1
    scuffs(c, r, 8, 54, 63, 0.12)
    grime(c, 210305, 0.65, 0.25)
    return c.render(dither=0.4, grain=0.18, seed=210306)


@tex("door_hotel", "Hotel Door", "door", "urban horror", "door hotel walnut keycard number brass",
     "doors")
def door_hotel():
    """Dark walnut with grooved bands, a brass room plaque, a card lock and a hanging sign."""
    r = rng(210400)
    c = Canvas("walnut")
    g = wood_grain(210401, XX, 18, 10.0)
    c.shade = 0.56 + (g - 0.5) * 0.16 + (fbm(8, 3, 210402, aspect=(4, 0.25)) - 0.5) * 0.12
    for y in (20, 44):
        c.shade[y, :] = 0.15
        c.shade[y + 1, :] += 0.12
    door_jamb(c, "oak_dark", 3, True, 210403)
    plate = sign_plate(c, 25, 7, 14, 7, "brass", 0.62)
    c.shade[plate & (YY == 10) & ((XX % 3) != 0) & (XX > 27) & (XX < 37)] = 0.25
    reader = rect(51, 24, 5, 8)
    c.paint(reader, "console")
    c.shade[reader] = 0.35
    c.shade += emboss(reader, 0.15, 0.2, 0.2)
    c.mat[25, 52] = mat(c, "btn_green")
    c.shade[25, 52] = 0.9
    c.shade[29, 52:55] = 0.1
    lever(c, 53, 35, "brass")
    tag = rect(44, 37, 6, 11)
    c.paint(tag, "btn_red")
    c.shade[tag] = 0.45
    c.shade += emboss(tag, 0.15, 0.15, 0.25)
    c.shade[tag & (YY == 40) & (XX > 44) & (XX < 49)] = 0.75
    c.shade[tag & (YY == 42) & (XX > 44) & (XX < 48)] = 0.7
    scuffs(c, r, 6, 54, 63, 0.12)
    grime(c, 210404, 0.6, 0.25)
    return c.render(dither=0.45, grain=0.2, seed=210405)


@tex("door_classroom", "Classroom Door", "door", "urban horror", "door school classroom wood wired glass window",
     "doors")
def door_classroom():
    """School door: oak with a wired-glass window, a push plate and a taped-up notice."""
    r = rng(210500)
    c = Canvas("veneer")
    g = wood_grain(210501, XX, 20, 9.0)
    c.shade = 0.52 + (g - 0.5) * 0.14 + (fbm(8, 3, 210502, aspect=(4, 0.25)) - 0.5) * 0.12
    door_jamb(c, "frame_paint", 3, True, 210503)
    win = rect(16, 8, 26, 22)
    trim = dilate(dilate(win)) & ~win
    c.paint(trim, "frame_paint")
    c.shade[trim] = 0.55
    c.shade += emboss(trim, 0.15, 0.2) * trim
    c.paint(win, "wired_glass")
    c.shade[win] = (0.45 + (fbm(3, 3, 210504) - 0.5) * 0.15 - (YY - 8) / 22 * 0.1)[win]
    wire = win & (((XX - 16) % 5 == 2) | ((YY - 8) % 5 == 2))
    c.paint(wire, "wire")
    c.shade[wire] = 0.6
    inset(c, win, 0.25, 0.0)
    note = rect(22, 36, 12, 9)
    c.paint(note, "paper")
    c.shade[note] = 0.7
    c.shade[note & (YY % 2 == 1) & (XX > 23) & (XX < 32) & (YY > 37)] = 0.4
    tape = rect(25, 35, 6, 1)
    c.paint(tape, "paint_cream")
    c.shade[tape] = 0.85
    c.shade[shift(note, 1, 1) & ~note] -= 0.15
    push = rect(51, 26, 6, 12)
    c.paint(push, "chrome")
    c.shade[push] = 0.6
    c.shade += emboss(push, 0.2, 0.2, 0.2)
    scuffs(c, r, 12, 52, 63, 0.18)
    grime(c, 210505, 0.55, 0.35)
    return c.render(dither=0.45, grain=0.2, seed=210506)


@tex("door_bathroom", "Restroom Door", "door", "urban horror", "door bathroom restroom toilet sign blue vent",
     "doors")
def door_bathroom():
    """Pale blue painted door with a restroom sign, a louvred vent and a push plate."""
    r = rng(210600)
    c = Canvas("door_blue")
    c.shade = 0.6 + (fbm(4, 4, 210601) - 0.5) * 0.12
    door_jamb(c, "frame_paint", 3, True, 210602)
    sign = rect(24, 8, 16, 16)
    c.paint(sign, "enamel")
    c.shade[sign] = 0.75
    c.shade += emboss(sign, 0.15, 0.2, 0.2)
    head = disc(32, 12, 1.8)
    body = Pen().poly([(29.5, 15), (34.5, 15), (35.5, 21.5), (28.5, 21.5)]).mask()
    fig = (head | body) & sign
    c.paint(fig, "ink_dark")
    c.shade[fig] = 0.3
    lv = (YY >= 42) & (YY < 56) & (XX >= 14) & (XX < 50)
    c.paint(lv, "frame_paint")
    c.shade[lv] = np.where((YY - 42) % 3 == 0, 0.75, np.where((YY - 42) % 3 == 1, 0.45, 0.15))[lv]
    c.shade += emboss(lv, 0.1, 0.2, 0.15) * ~lv
    push = rect(50, 26, 6, 12)
    c.paint(push, "chrome")
    c.shade[push] = 0.6
    c.shade += emboss(push, 0.2, 0.2, 0.2)
    p = peel(c, 210603, 0.87, "primer", 0.5)
    scuffs(c, r, 8, 56, 63, 0.14)
    grime(c, 210604, 0.55, 0.35)
    return c.render(dither=0.45, grain=0.2, seed=210605)


@tex("door_reinforced", "Reinforced Door", "door", "military industrial postapoc", "door reinforced steel heavy brace bolts",
     "doors")
def door_reinforced():
    """Heavy steel leaf braced with a bolted X of flat bar inside a riveted border."""
    r = rng(210700)
    c = Canvas("door_steel")
    c.shade = 0.5 + (fbm(4, 4, 210701) - 0.5) * 0.16 + (fbm(16, 2, 210702) - 0.5) * 0.06
    border = ((XX < 6) | (XX >= 58) | (YY < 6) | (YY >= 58))
    c.shade[border] += 0.06
    c.shade += emboss(border, 0.18, 0.2, 0.2)
    x1 = Pen().line([(6, 6), (57, 57)], width=6).mask()
    x2 = Pen().line([(57, 6), (6, 57)], width=6).mask()
    brace = (x1 | x2) & ~border
    c.paint(brace, "door_dark")
    c.shade[brace] = (0.6 + (fbm(8, 2, 210703) - 0.5) * 0.1)[brace]
    c.shade += emboss(brace, 0.2, 0.22, 0.3, 2) * ~border
    for x, y in ((14, 14), (48, 14), (14, 48), (48, 48), (30, 30)):
        stamp(c.shade, x, y, BOLT_HEAD, BOLT_SHADOW)
    for k in range(4, 60, 7):
        for x, y in ((2, k), (60, k), (k, 2), (k, 60)):
            stamp(c.shade, x, y, RIVET_HEAD, RIVET_SHADOW)
    st = rain_streaks(r, 6, 210704, lmin=6, lmax=20, wmax=2)
    c.paint((st + (BAYER - 0.5) * 0.3 > 0.6), "rust_stain")
    c.shade -= st * 0.12
    scratches(c, r, 12, 0.12)
    grime(c, 210705, 0.55, 0.35)
    return c.render(dither=0.5, grain=0.25, seed=210706)


@tex("door_vault", "Vault Door", "door", "urban military industrial", "door vault round steel bank safe wheel bolts",
     "doors")
def door_vault():
    """A round vault door: polished steel, a ring of locking bolts and a three-spoke wheel."""
    r = rng(210800)
    c = Canvas("sec_steel")
    c.shade = 0.42 + (fbm(4, 4, 210801) - 0.5) * 0.12
    d = np.hypot(XX + 0.5 - 32, YY + 0.5 - 32)
    a = np.arctan2(YY + 0.5 - 32, XX + 0.5 - 32)
    door = d < 29
    c.paint(door, "brushed")
    rings = np.sin(d * 1.6) * 0.03
    c.shade[door] = (0.55 + rings + (fbm(2, 5, 210802, aspect=(0.3, 4)) - 0.5) * 0.08 - (XX + YY - 64) / 160)[door]
    c.shade[(d >= 29) & (d < 31)] = 0.18
    c.shade[(d >= 27) & (d < 29)] += 0.12
    c.shade[(d >= 21) & (d < 22)] -= 0.18
    c.shade[(d >= 22) & (d < 23)] += 0.1
    for k in range(12):
        t = k * math.pi / 6
        bx, by = 32 + math.cos(t) * 25, 32 + math.sin(t) * 25
        b = disc(bx, by, 1.8)
        c.shade[b] = (0.7 - (wrapd(XX, bx) + wrapd(YY, by)) * 0.1)[b]
    hub = d < 4.5
    for k in range(3):
        t = k * 2 * math.pi / 3 - math.pi / 2
        sp = Pen().line([(32, 32), (32 + math.cos(t) * 15, 32 + math.sin(t) * 15)], width=3).mask()
        c.paint(sp, "chrome")
        c.shade[sp] = 0.6
        c.shade += emboss(sp, 0.2, 0.2, 0.25) * (door & ~sp)
        knob = disc(32 + math.cos(t) * 15, 32 + math.sin(t) * 15, 2.4)
        c.paint(knob, "chrome")
        c.shade[knob] = 0.75
    c.paint(hub, "chrome")
    c.shade[hub] = (0.65 - (XX + YY - 64) / 20)[hub]
    hinge = rect(0, 18, 4, 28)
    c.paint(hinge, "door_dark")
    c.shade[hinge] = 0.45
    c.shade += emboss(hinge, 0.2, 0.2, 0.2)
    scratches(c, r, 8, 0.08, mask=door)
    return c.render(dither=0.45, grain=0.2, seed=210803)


@tex("door_bars", "Barred Cell Gate", "door", "horror military medieval", "door bars cell prison gate iron jail",
     "doors")
def door_bars():
    """A gate of round iron bars and flat rails, the dark cell showing through."""
    r = rng(210900)
    c = Canvas("void")
    c.shade = 0.35 + (fbm(3, 4, 210901) - 0.5) * 0.2 - np.abs(YY - 32) / 64 * 0.2
    back = (YY % 16 == 15) | (((XX + (YY // 16) * 8) % 16) == 15)
    c.shade[back] -= 0.1
    lx = XX % 8
    bar = (lx >= 3) & (lx < 6)
    c.paint(bar, "iron")
    c.shade[bar] = cyl((lx - 4.5) / 1.6)[bar] * 0.9
    c.shade[(lx == 6) & ~bar] -= 0.12
    for y in (4, 34, 58):
        rail = rect(0, y, S, 3)
        c.paint(rail, "iron")
        c.shade[rail] = np.array([0.75, 0.55, 0.3])[np.clip(YY - y, 0, 2)][rail]
        c.shade[(YY == y + 3) & ~rail] -= 0.15
    lock = rect(48, 28, 10, 14)
    c.paint(lock, "iron")
    c.shade[lock] = 0.45
    c.shade += emboss(lock, 0.2, 0.22, 0.25)
    c.shade[34:37, 52] = 0.05
    rust = (fbm(8, 3, 210902) + (white(210903) - 0.5) * 0.3 > 0.62) & (c.mat == mat(c, "iron"))
    c.paint(rust, "rust")
    return c.render(dither=0.5, grain=0.25, seed=210904)


@tex("door_glass", "Glass Sliding Door", "door", "urban scifi", "door glass automatic sliding shop lobby aluminium",
     "doors")
def door_glass():
    """Automatic sliding doors: aluminium frames, safety dots, a dim lobby behind the glass."""
    r = rng(211000)
    c = Canvas("alu")
    c.shade = np.full((S, S), 0.6)
    head = YY < 6
    c.shade[head] = (0.55 + (YY == 0) * 0.2 - (YY == 5) * 0.2)[head]
    sensor = rect(28, 1, 8, 3)
    c.paint(sensor, "console")
    c.shade[sensor] = 0.4
    c.mat[2, 33] = mat(c, "led_red")
    c.shade[2, 33] = 0.9
    panes = rect(4, 9, 23, 50) | rect(37, 9, 23, 50)
    view = 0.4 + (fbm(3, 3, 211001) - 0.5) * 0.12 - (YY - 9) / 50 * 0.15
    lit = ((XX % 16 > 3) & (XX % 16 < 9) & (YY > 12) & (YY < 16))
    view = np.where(lit, 0.85, view)
    c.paint(panes, "lobby")
    c.shade[panes] = view[panes]
    gl = panes & (((XX - YY) % 30 < 2) | ((XX - YY) % 30 == 5))
    c.shade[gl] += 0.22
    dots = panes & (YY == 34) & (XX % 4 == 1)
    c.paint(dots, "spray_white")
    c.shade[dots] = 0.6
    c.shade[(XX == 31) | (XX == 32)] = np.where(XX == 31, 0.3, 0.15)[(XX == 31) | (XX == 32)]
    inset(c, panes, 0.25, 0.0)
    c.shade[YY >= 59] = 0.5
    c.shade[YY == 59] = 0.75
    scratches(c, r, 4, 0.06, mask=panes)
    return c.render(dither=0.4, grain=0.15, seed=211002)


@tex("door_garage", "Garage Door", "door", "urban", "door garage sectional white paint panel",
     "doors")
def door_garage():
    """Sectional up-and-over garage door: four panels with raised fields, dented and grimy."""
    r = rng(211100)
    c = Canvas("garage_white")
    c.shade = 0.62 + (fbm(4, 4, 211101) - 0.5) * 0.1 + (fbm(8, 2, 211102, aspect=(4, 0.25)) - 0.5) * 0.05
    sec = YY % 16
    c.shade[sec == 15] = 0.2
    c.shade[sec == 0] += 0.12
    for y0 in range(0, S, 16):
        for x0 in (3, 33):
            fielded(c, x0, y0 + 3, x0 + 28, y0 + 13, 2, 0.8)
    handle = rect(28, 54, 8, 2)
    c.paint(handle, "chrome")
    c.shade[handle] = 0.6
    c.shade[shift(handle, 1, 1) & ~handle] -= 0.2
    for _ in range(3):
        dx, dy = r.uniform(4, 60), r.uniform(36, 62)
        bump = np.exp(-(wrapd(XX + 0.5, dx) ** 2 + wrapd(YY + 0.5, dy) ** 2) / 8)
        c.shade += relief(-bump, 1.8)
    st = rain_streaks(r, 5, 211103, lmin=6, lmax=20, wmax=2)
    c.shade -= st * 0.14
    grime(c, 211104, 0.55, 0.3)
    c.shade -= np.clip((YY - 48) / 16.0, 0, 1) * 0.1
    return c.render(dither=0.45, grain=0.2, seed=211105)


@tex("door_elevator", "Elevator Door", "door", "urban scifi horror", "door elevator lift steel brushed floor indicator",
     "doors")
def door_elevator():
    """Brushed steel lift doors meeting in the middle, a floor indicator above."""
    r = rng(211200)
    c = Canvas("brushed")
    c.shade = 0.56 + (fbm(2, 6, 211201, aspect=(4, 0.25)) - 0.5) * 0.16 + (white(211202) - 0.5) * 0.04
    door_jamb(c, "sec_steel", 4, False, 211203)
    head = YY < 9
    c.paint(head, "sec_steel")
    c.shade[head] = 0.45
    c.shade[YY == 0] = 0.7
    c.shade[YY == 8] = 0.2
    disp = rect(24, 2, 16, 5)
    c.paint(disp, "void")
    c.shade[disp] = 0.15
    seg = disp & (YY == 4) & (XX % 3 != 0) & (XX > 25) & (XX < 32)
    c.paint(seg, "led_amber")
    c.shade[seg] = 0.9
    arr = (YY >= 3) & (YY <= 5) & (np.abs(XX - 36) <= (YY - 3)) & disp
    c.paint(arr, "led_amber")
    c.shade[arr] = 0.9
    split = (XX == 31) | (XX == 32)
    c.shade[split & ~head] = np.where(XX == 31, 0.15, 0.35)[split & ~head]
    c.shade[(XX == 30) & ~head] += 0.08
    smudge = blob_mask(211204, 0.1, 4, 3) & (YY > 24) & (YY < 44)
    c.shade[smudge] -= 0.05
    scratches(c, r, 6, 0.08, 3, 9)
    return c.render(dither=0.4, grain=0.15, seed=211205)


@tex("door_pressure", "Pressure Door", "door", "industrial scifi military", "door pressure seal hatch wheel orange heavy",
     "doors")
def door_pressure():
    """A sealed pressure hatch: orange steel in a rubber seal, a hand wheel and locking dogs."""
    r = rng(211300)
    c = Canvas("door_dark")
    c.shade = 0.45 + (fbm(4, 4, 211301) - 0.5) * 0.14
    hz = (XX < 4) | (XX >= 60) | (YY < 4) | (YY >= 60)
    hazard_paint(c, hz, 211302, 8, 0.8)
    door = chamfer_rect(7, 6, 50, 52, 8)
    seal = dilate(door) & ~door
    c.paint(seal, "rubber_seal")
    c.shade[seal] = 0.3
    c.paint(door, "safety_orange")
    c.shade[door] = (0.55 + (fbm(6, 3, 211303) - 0.5) * 0.14)[door]
    c.shade += emboss(door, 0.2, 0.22, 0.3, 2)
    ring = (np.hypot(XX + 0.5 - 32, YY + 0.5 - 30) < 10) & (np.hypot(XX + 0.5 - 32, YY + 0.5 - 30) >= 8)
    sp = Pen().line([(23, 30), (41, 30)], width=2).line([(32, 21), (32, 39)], width=2).mask() & disc(32, 30, 9)
    wheel = ring | sp | disc(32, 30, 2.5)
    c.paint(wheel, "iron")
    c.shade[wheel] = 0.65
    c.shade[ring & (YY < 30)] = 0.8
    c.shade[shift(wheel, 1, 1) & ~wheel] -= 0.22
    for x, y in ((10, 14), (10, 46), (52, 14), (52, 46)):
        dog = rect(x, y, 3, 6)
        c.paint(dog, "iron")
        c.shade[dog] = 0.6
        c.shade += emboss(dog, 0.2, 0.2, 0.25)
    chips = chip_paint(c, door, 211304, 0.78, None, "door_steel", True)
    st = rain_streaks(r, 5, 211305, lmin=6, lmax=18, wmax=2)
    c.shade -= st * 0.12
    grime(c, 211306, 0.55, 0.35)
    return c.render(dither=0.5, grain=0.25, seed=211307)


@tex("door_ship_hatch", "Ship Hatch", "door", "military industrial", "door hatch ship navy oval watertight dogs",
     "doors")
def door_ship_hatch():
    """An oval watertight door in a grey bulkhead, with six locking dogs and weld seams."""
    r = rng(211400)
    c = Canvas("navy_grey")
    c.shade = 0.48 + (fbm(4, 4, 211401) - 0.5) * 0.14
    weld = (YY == 2) | (XX == 2)
    c.shade[weld] += 0.06
    e = ((XX + 0.5 - 32) / 22) ** 2 + ((YY + 0.5 - 33) / 29) ** 2
    rim = (e < 1) & (e >= 0.78)
    door = e < 0.78
    c.shade[rim] = (0.62 - (YY - 33) / 64)[rim]
    c.shade[(e >= 1) & (e < 1.08)] -= 0.18
    c.shade[door] = (0.5 + (fbm(6, 3, 211402) - 0.5) * 0.12)[door]
    c.shade += emboss(door, 0.18, 0.2, 0.0) * door
    for t in (-2.4, -1.6, -0.7, 0.7, 1.6, 2.4):
        x, y = 32 + math.cos(t) * 21, 33 + math.sin(t) * 28
        dog = disc(x, y, 1.8) | Pen().line([(x, y), (x + math.cos(t) * -4, y + math.sin(t) * -4)], width=2).mask()
        c.paint(dog, "iron")
        c.shade[dog] = 0.6
        c.shade[shift(dog, 1, 1) & ~dog] -= 0.2
    hh = rect(9, 16, 3, 6) | rect(9, 44, 3, 6)
    c.paint(hh, "iron")
    c.shade[hh] = 0.55
    c.shade += emboss(hh, 0.2, 0.2, 0.2)
    lv = Pen().line([(44, 33), (52, 33)], width=2).mask()
    c.paint(lv, "iron")
    c.shade[lv] = 0.7
    c.shade[shift(lv, 1, 1) & ~lv] -= 0.2
    st = rain_streaks(r, 7, 211403, lmin=6, lmax=22, wmax=2)
    c.paint((st + (BAYER - 0.5) * 0.3 > 0.55), "rust_stain")
    c.shade -= st * 0.12
    chip_paint(c, np.ones((S, S), bool), 211404, 0.84, None, "steel", True)
    return c.render(dither=0.5, grain=0.25, seed=211405)


@tex("door_dungeon", "Dungeon Door", "door", "medieval fantasy horror", "door dungeon oak plank iron band grille ring",
     "doors")
def door_dungeon():
    """Thick oak planks bound with riveted iron, a barred grille and an iron ring pull."""
    r = rng(211500)
    c = Canvas("oak_dark")
    plank_leaf(c, r, 211501, np.ones((S, S), bool), 5, 0, S, "oak_dark")
    grille = rect(22, 12, 20, 14)
    c.paint(grille, "void")
    c.shade[grille] = (0.25 + (fbm(3, 3, 211502) - 0.5) * 0.2)[grille]
    c.shade += emboss(~grille, 0, 0, cast=0.3, cast_len=2) * grille
    gb = grille & ((XX - 22) % 5 >= 2) & ((XX - 22) % 5 < 4)
    c.paint(gb, "iron_black")
    c.shade[gb] = np.where((XX - 22) % 5 == 2, 0.7, 0.4)[gb]
    gf = dilate(dilate(grille)) & ~grille
    c.paint(gf, "iron_black")
    c.shade[gf] = 0.5
    c.shade += emboss(gf, 0.2, 0.2, 0.2)
    for y in (4, 34, 54):
        strap(c, 0, y, S, 5, "iron_black", 9, 211503 + y)
    ring = (np.abs(np.hypot(XX + 0.5 - 50, YY + 0.5 - 46) - 3.5) < 1.0)
    c.paint(ring, "iron_black")
    c.shade[ring] = (0.6 - (YY - 46) / 10)[ring]
    stamp(c.shade, 49, 41, DOME_HEAD, DOME_SHADOW)
    c.shade[shift(ring, 1, 1) & ~ring] -= 0.18
    rust = (c.mat == mat(c, "iron_black")) & (fbm(8, 3, 211504) + (white(211505) - 0.5) * 0.3 > 0.65)
    c.paint(rust, "rust")
    grime(c, 211506, 0.55, 0.35)
    return c.render(dither=0.5, grain=0.3, seed=211507)


@tex("door_iron_gate", "Wrought Iron Gate", "door", "medieval fantasy horror classic", "door gate iron wrought bars spear scroll",
     "doors")
def door_iron_gate():
    """A black wrought-iron gate with spear-head finials and scrolls, a dark way behind."""
    r = rng(211600)
    c = Canvas("void")
    c.shade = 0.38 + (fbm(3, 4, 211601) - 0.5) * 0.2 - (YY / 64) * 0.12
    stone = (YY % 12 == 11) | (((XX + (YY // 12) * 9) % 18) == 17)
    c.shade[stone] -= 0.1
    iron = np.zeros((S, S), bool)
    for x in range(4, S, 8):
        iron |= rect(x, 8, 2, 56)
        iron |= Pen().poly([(x - 1.5, 9), (x + 1, 2), (x + 3.5, 9)]).mask()
    for y in (12, 44, 60):
        iron |= rect(0, y, S, 2)
    pen = Pen()
    for x in range(8, S, 16):
        pen.ellipse(x - 3.5, 15, x + 3.5, 22)
    sc = pen.mask() & ~Pen().ellipse(0, 0, 0, 0).mask()
    inner = Pen()
    for x in range(8, S, 16):
        inner.ellipse(x - 2, 16.5, x + 2, 20.5)
    sc &= ~inner.mask()
    iron |= sc
    c.paint(iron, "iron_black")
    c.shade[iron] = (0.55 + (fbm(8, 2, 211602) - 0.5) * 0.2)[iron]
    c.shade[iron & ~shift(iron, 0, 1)] += 0.2
    c.shade[shift(iron, 1, 1) & ~iron] -= 0.15
    rust = iron & (fbm(8, 3, 211603) + (white(211604) - 0.5) * 0.3 > 0.68)
    c.paint(rust, "rust")
    return c.render(dither=0.5, grain=0.25, seed=211605)


@tex("door_portcullis", "Portcullis", "door", "medieval fantasy", "door portcullis castle gate lattice spikes iron wood",
     "doors")
def door_portcullis():
    """An iron-shod timber lattice with pointed teeth, dropped across a dark gateway."""
    r = rng(211700)
    c = Canvas("void")
    c.shade = 0.3 + (fbm(3, 4, 211701) - 0.5) * 0.2
    vx, hy = XX % 13, YY % 13
    vb = (vx < 4) & (YY < 56)
    hb = (hy < 3) & (YY < 54)
    teeth = Pen()
    for x in range(0, S + 13, 13):
        teeth.poly([(x - 0.5, 54), (x + 4.5, 54), (x + 2, 62)])
    tm = teeth.mask()
    c.paint(vb | hb, "oak_dark")
    c.shade[vb] = (0.5 + (wood_grain(211702, XX, 20, 8.0) - 0.5) * 0.14 + np.array([0.18, 0.06, -0.04, -0.16])[np.clip(vx, 0, 3)])[vb]
    c.shade[hb & ~vb] = (0.45 + np.array([0.15, 0.0, -0.15])[np.clip(hy, 0, 2)])[hb & ~vb]
    c.shade[shift(hb, 1, 0) & ~hb & ~vb] -= 0.18
    cap = (vb & hb) | tm
    c.paint(cap, "iron_black")
    c.shade[cap] = 0.55
    c.shade[tm] = (0.65 - (XX % 13) / 10)[tm]
    for y in range(1, 54, 13):
        for x in range(1, S, 13):
            stamp(c.shade, x, y, RIVET_HEAD, RIVET_SHADOW)
    grime(c, 211703, 0.55, 0.35)
    return c.render(dither=0.5, grain=0.3, seed=211704)


@tex("door_broken", "Broken Door", "door", "horror postapoc urban", "door broken wood smashed hole splinter old",
     "doors")
def door_broken():
    """An old panel door kicked in: a splintered hole, cracked panels, a dropped hinge."""
    r = rng(211800)
    c = Canvas("wood_door")
    gv = wood_grain(211801, XX, 22, 8.0)
    c.shade = 0.5 + (gv - 0.5) * 0.14 + (fbm(8, 3, 211802, aspect=(4, 0.25)) - 0.5) * 0.12
    for x0, x1 in ((9, 30), (34, 55)):
        for y0, y1 in ((8, 28), (35, 55)):
            fielded(c, x0, y0, x1, y1, 3)
    c.shade -= 0.06
    hole = ragged(r, 24, 22, 11, 9, 22, 0.55)
    for _ in range(5):
        a = r.uniform(0, 6.28)
        hole |= Pen().poly([(24 + math.cos(a) * 8, 22 + math.sin(a) * 6),
                            (24 + math.cos(a + 0.15) * 15, 22 + math.sin(a + 0.15) * 13),
                            (24 + math.cos(a + 0.3) * 8, 22 + math.sin(a + 0.3) * 6)]).mask()
    c.paint(hole, "void")
    c.shade[hole] = (0.15 + (fbm(3, 3, 211805) - 0.5) * 0.1)[hole]
    raw = dilate(hole) & ~hole
    c.paint(raw, "wood")
    c.shade[raw] = 0.8
    c.shade += emboss(~hole, 0.0, 0.0, cast=0.3, cast_len=2) * hole
    for a in (0.2, 2.8, 4.4):
        m = crack(r, 24 + math.cos(a) * 12, 22 + math.sin(a) * 10, 14, a, 0.3, 0.1) & ~hole
        draw_crack(c, m, 0.3, 0.08)
    hinge = rect(1, 46, 3, 7)
    c.paint(hinge, "iron")
    c.shade[hinge] = 0.5
    c.shade += emboss(hinge, 0.2, 0.2, 0.2)
    c.paint((XX == 63) | (YY == 63), "wood_gap")
    scuffs(c, r, 14, 50, 63, 0.18)
    grime(c, 211806, 0.5, 0.4)
    return c.render(dither=0.5, grain=0.3, seed=211807)


@tex("door_barricaded", "Barricaded Door", "door", "horror postapoc", "door barricade boards planks nailed blocked",
     "doors")
def door_barricaded():
    """A door boarded shut: three rough planks nailed across it, one on a slant."""
    r = rng(211900)
    c = Canvas("wood_door")
    gv = wood_grain(211901, XX, 22, 8.0)
    c.shade = 0.38 + (gv - 0.5) * 0.12 + (fbm(8, 3, 211902, aspect=(4, 0.25)) - 0.5) * 0.12
    for x0, x1 in ((9, 30), (34, 55)):
        for y0, y1 in ((8, 28), (35, 55)):
            fielded(c, x0, y0, x1, y1, 3, 0.7)
    grime(c, 211903, 0.5, 0.4)
    boards = [Pen().poly([(-2, 10), (66, 13), (66, 21), (-2, 18)]).mask(),
              Pen().poly([(-2, 42), (66, 38), (66, 46), (-2, 50)]).mask(),
              Pen().poly([(4, 60), (52, -2), (60, 3), (12, 66)]).mask()]
    st = np.zeros((S, S))
    for k, b in enumerate(boards):
        g = wood_grain(211904 + k, XX + YY * (0.1 if k < 2 else -1.1), 18, 7.0)
        c.paint(b, "wood_grey")
        c.shade[b] = (0.58 + (g - 0.5) * 0.2 + (fbm(8, 3, 211910 + k) - 0.5) * 0.12)[b]
        c.shade += emboss(b, 0.14, 0.18, 0.4, 2) * ~b
        ys, xs = np.nonzero(b & ((XX == 6) | (XX == 58)))
        for x, y in list(zip(xs, ys))[1::3][:2]:
            c.mat[y, x] = mat(c, "iron")
            c.shade[y, x] = 0.85
            c.shade[(y + 1) % S, (x + 1) % S] -= 0.2
            streak(st, r, x, y + 1, r.integers(2, 6), strength=0.8, wander=0.0)
    c.paint(st > 0.3, "rust_stain")
    return c.render(dither=0.5, grain=0.3, seed=211920)


@tex("door_keypad", "Keypad Door", "door", "scifi military industrial", "door keypad code lock steel security panel",
     "doors")
def door_keypad():
    """A dark steel door locked by a code: a 12-key pad, a little screen and a red lamp."""
    r = rng(212000)
    c = Canvas("sec_steel")
    c.shade = 0.48 + (fbm(4, 4, 212001) - 0.5) * 0.12
    door_jamb(c, "door_dark", 3, True, 212002)
    for y in (16, 46):
        c.shade[y, 3:61] = 0.2
        c.shade[y + 1, 3:61] += 0.1
    pad = rect(44, 22, 13, 20)
    c.paint(pad, "console")
    c.shade[pad] = 0.4
    c.shade += emboss(pad, 0.2, 0.22, 0.25)
    scr = rect(46, 24, 9, 4)
    c.paint(scr, "screen_green")
    c.shade[scr] = 0.35
    c.shade[25, 47:52] = 0.8
    for i in range(3):
        for j in range(4):
            button(c, 46 + i * 3, 29 + j * 3, 2, 2, "breaker", 0.55)
    c.mat[23, 55] = mat(c, "led_red")
    c.shade[23, 55] = 1.0
    lamp = disc(32, 8, 2)
    c.paint(lamp, "led_red")
    c.shade[lamp] = 0.8
    c.shade[7, 31] = 1.0
    scratches(c, r, 8, 0.08)
    grime(c, 212003, 0.6, 0.3)
    return c.render(dither=0.45, grain=0.2, seed=212004)


@tex("door_boss", "Great Iron Gate", "door", "fantasy horror classic", "door gate iron spikes runes red glow boss arena",
     "doors")
def door_boss():
    """A huge black iron gate studded with spikes, a ring of glowing red runes at its heart."""
    r = rng(212100)
    c = Canvas("iron_black")
    c.shade = 0.45 + (fbm(4, 4, 212101) - 0.5) * 0.16
    seam = (XX == 31) | (XX == 32)
    c.paint(seam, "rune_red")
    c.shade[seam] = np.where(XX == 31, 0.55, 0.35)[seam]
    for y in range(6, S, 14):
        for x in range(6, S, 14):
            if abs(x - 32) < 14 and abs(y - 32) < 14:
                continue
            d = np.maximum(np.abs(XX - x), np.abs(YY - y))
            sp = d <= 3
            c.shade[sp] = (0.55 + ((XX - x) < (YY - y)) * 0.2 - ((XX - x) > -(YY - y)) * 0.25)[sp]
    d = np.hypot(XX + 0.5 - 32, YY + 0.5 - 32)
    ring = (d >= 10) & (d < 14)
    c.shade[ring] = 0.3
    a = np.arctan2(YY + 0.5 - 32, XX + 0.5 - 32)
    rune = ring & (d >= 11) & (d < 13) & (np.sin(a * 9) > 0.2) & (((a * 9 / math.pi) % 2) < 1.4)
    c.paint(rune, "rune_red")
    c.shade[rune] = 0.85
    glow = (d >= 8) & (d < 16) & ~ring
    c.shade[glow] += 0.06
    core = d < 7
    c.shade[core] = (0.6 - d / 20)[core]
    c.shade += emboss(core, 0.2, 0.2, 0.25)
    eye = disc(32, 32, 2.2)
    c.paint(eye, "rune_red")
    c.shade[eye] = 0.95
    for k in range(4, 60, 6):
        for x, y in ((1, k), (60, k)):
            stamp(c.shade, x, y, RIVET_HEAD, RIVET_SHADOW)
    grime(c, 212102, 0.55, 0.3)
    return c.render(dither=0.45, grain=0.2, seed=212103)


@tex("door_exit", "Emergency Exit Door", "door", "urban industrial horror", "door exit emergency fire push bar green sign",
     "doors")
def door_exit():
    """A grey steel fire exit with a panic bar and a lit green exit sign."""
    r = rng(212200)
    c = Canvas("door_steel")
    c.shade = 0.55 + (fbm(4, 4, 212201) - 0.5) * 0.1
    door_jamb(c, "frame_paint", 3, True, 212202)
    sign = rect(16, 7, 32, 11)
    c.paint(sign, "exit_green")
    c.shade[sign] = 0.55
    c.shade += emboss(sign, 0.15, 0.2, 0.2)
    head = disc(22, 9.5, 1.2)
    fig = head | Pen().line([(22, 11), (20.5, 14)], width=1).line([(20.5, 14), (19, 16.5)], width=1) \
        .line([(20.5, 14), (23, 16.5)], width=1).line([(21.5, 12), (24, 13)], width=1).line([(21.5, 12), (19, 13)], width=1).mask()
    arrow = Pen().poly([(30, 11), (39, 11), (39, 9), (44, 12.5), (39, 16), (39, 14), (30, 14)]).mask()
    w = (fig | arrow) & sign
    c.paint(w, "spray_white")
    c.shade[w] = 0.85
    bar = rect(6, 32, 52, 4)
    c.paint(bar, "chrome")
    c.shade[bar] = np.array([0.85, 0.65, 0.5, 0.3])[np.clip(YY - 32, 0, 3)][bar]
    c.shade[(YY == 36) & (XX >= 6) & (XX < 58)] -= 0.2
    for x in (6, 54):
        bk = rect(x, 30, 4, 8)
        c.paint(bk, "door_dark")
        c.shade[bk] = 0.5
        c.shade += emboss(bk, 0.2, 0.2, 0.2)
    scuffs(c, r, 10, 50, 63, 0.16)
    grime(c, 212203, 0.55, 0.3)
    return c.render(dither=0.45, grain=0.2, seed=212204)


@tex("door_shutter", "Security Shutter", "door", "urban postapoc", "door shutter grille gate scissor shop security lattice",
     "doors")
def door_shutter():
    """A collapsible scissor gate across a dark shopfront, padlocked at the bottom bar."""
    r = rng(212300)
    c = Canvas("lobby")
    c.shade = 0.28 + (fbm(3, 3, 212301) - 0.5) * 0.15
    shelf = ((YY % 14) == 10) & (YY < 50)
    c.shade[shelf] += 0.12
    lx = XX % 16
    post = (lx == 0) | (lx == 1)
    lat = ~post & (((XX + YY) % 16 == 0) | ((XX - YY) % 16 == 0))
    knot = ~post & ((XX % 16 == 8) & (YY % 16 == 8) | (XX % 16 == 0) & (YY % 16 == 0))
    g = post | lat
    c.paint(g, "galv")
    c.shade[post] = np.where(lx == 0, 0.8, 0.5)[post]
    c.shade[lat] = 0.62
    c.shade[g & (YY % 16 == 8) & (XX % 16 == 8)] = 0.9
    c.shade[shift(g, 1, 1) & ~g] -= 0.14
    bot = YY >= 58
    c.paint(bot, "galv")
    c.shade[bot] = np.array([0.8, 0.65, 0.55, 0.5, 0.4, 0.3])[np.clip(YY - 58, 0, 5)][bot]
    lock = rect(29, 54, 6, 7)
    c.paint(lock, "brass")
    c.shade[lock] = 0.6
    c.shade += emboss(lock, 0.2, 0.2, 0.25)
    shk = (np.abs(np.hypot(XX + 0.5 - 32, YY + 0.5 - 54) - 2.2) < 0.7) & (YY < 54)
    c.paint(shk, "chrome")
    c.shade[shk] = 0.7
    rust = g & (fbm(8, 3, 212302) + (white(212303) - 0.5) * 0.3 > 0.7)
    c.paint(rust, "rust")
    return c.render(dither=0.45, grain=0.2, seed=212304)


@tex("door_quarantine", "Quarantine Door", "door", "horror scifi", "door quarantine sealed lab warning white red",
     "doors")
def door_quarantine():
    """A sealed lab door: white panels, red-and-white warning border, a frosted window and a warning disc."""
    r = rng(212400)
    c = Canvas("enamel")
    c.shade = 0.68 + (fbm(4, 4, 212401) - 0.5) * 0.08
    border = (XX < 5) | (XX >= 59) | (YY < 5) | (YY >= 59)
    stripe = ((XX + YY) % 10) < 5
    c.paint(border & stripe, "btn_red")
    c.shade[border] = (0.55 + (fbm(8, 2, 212402) - 0.5) * 0.1)[border]
    c.shade += emboss(~border, 0.15, 0.15, 0.2) * ~border
    win = chamfer_rect(20, 9, 24, 14, 3)
    c.paint(win, "ice")
    c.shade[win] = (0.7 + (fbm(6, 3, 212403) - 0.5) * 0.2)[win]
    inset(c, win, 0.25, 0.0)
    d = np.hypot(XX + 0.5 - 32, YY + 0.5 - 40)
    disc_m = d < 9
    c.paint(disc_m, "hz_yellow")
    c.shade[disc_m] = 0.7
    c.shade[(d >= 7.5) & (d < 9)] = 0.4
    sym = ((np.abs(XX + 0.5 - 32) < 1.2) & (np.abs(YY + 0.5 - 40) < 5)) | ((np.abs(YY + 0.5 - 40) < 1.2) & (np.abs(XX + 0.5 - 32) < 5))
    sym = (sym | ((d >= 5.5) & (d < 6.6))) & disc_m
    c.paint(sym, "hz_black")
    c.shade[sym] = 0.3
    c.paint((d >= 7.5) & (d < 9), "hz_black")
    gasket = (YY == 53) & ~border
    c.paint(gasket, "rubber_seal")
    c.shade[gasket] = 0.3
    st = rain_streaks(r, 4, 212404, lmin=6, lmax=16, wmax=2)
    c.shade -= st * 0.1
    grime(c, 212405, 0.6, 0.3)
    return c.render(dither=0.4, grain=0.18, seed=212406)


@tex("door_stone_sealed", "Sealed Stone Door", "door", "ancient fantasy medieval", "door stone sealed ancient slab carved circle",
     "doors")
def door_stone_sealed():
    """A great stone slab carved with a ringed seal, set in heavy blocks, cracked by age."""
    r = rng(212500)
    c = Canvas("field_grey")
    plain_noise(c, 212501, 0.55, 0.2, 0.08)
    c.shade += relief(fbm(8, 4, 212502), 1.2)
    frame = (XX < 6) | (XX >= 58) | (YY < 6)
    c.shade[frame] += 0.05
    c.shade[(XX == 6) | (XX == 57) | ((YY == 6) & ~((XX < 6) | (XX >= 58)))] = 0.2
    c.shade[(YY % 16 == 0) & frame] = 0.25
    d = np.hypot(XX + 0.5 - 32, YY + 0.5 - 34)
    a = np.arctan2(YY + 0.5 - 34, XX + 0.5 - 32)
    groove = ((d > 18) & (d < 19.5)) | ((d > 12) & (d < 13.2)) | ((d < 12) & (np.abs(np.sin(a * 4)) < 0.12) & (d > 4))
    groove |= (d > 3) & (d < 4.2)
    c.shade[groove] -= 0.3
    c.shade[shift(groove, -1, -1) & ~groove] -= 0.08
    c.shade[shift(groove, 1, 1) & ~groove] += 0.14
    for k in range(8):
        t = k * math.pi / 4 + math.pi / 8
        g = disc(32 + math.cos(t) * 15.8, 34 + math.sin(t) * 15.8, 1.3)
        c.shade[g] -= 0.2
    for x, y, aa in ((40, 6, 1.9), (12, 58, -1.2)):
        draw_crack(c, crack(r, x, y, 22, aa, 0.4, 0.1) & ~frame, 0.28, 0.06)
    lich = (fbm(8, 3, 212503) + (white(212504) - 0.5) * 0.2 > 0.8)
    c.paint(lich, "lichen")
    grime(c, 212505, 0.55, 0.4)
    return c.render(dither=0.5, grain=0.3, seed=212506)


@tex("door_portal", "Magic Portal", "door", "fantasy scifi", "door portal magic energy swirl purple glow arch",
     "doors")
def door_portal():
    """A swirling violet portal held in a stone frame."""
    r = rng(212600)
    c = Canvas("field_grey")
    plain_noise(c, 212601, 0.5, 0.2, 0.08)
    frame = (XX < 6) | (XX >= 58) | (YY < 6)
    jt = frame & (((YY % 12 == 11) & (XX < 6)) | ((YY % 12 == 5) & (XX >= 58)) | ((YY < 6) & ((XX % 16) == 15)))
    c.shade[jt] = 0.25
    c.shade += emboss(frame, 0.15, 0.2, 0.3, 2)
    field = ~frame
    d = np.hypot(XX + 0.5 - 32, YY + 0.5 - 36)
    a = np.arctan2(YY + 0.5 - 36, XX + 0.5 - 32)
    sw = np.sin(a * 3 + d * 0.45 + fbm(3, 3, 212602) * 4)
    c.paint(field, "portal")
    c.shade[field] = (0.45 + sw * 0.2 + np.clip(1 - d / 24, 0, 1) * 0.35)[field]
    spark = field & (white(212603) < 0.02)
    c.shade[spark] = 1.0
    c.shade[field & dilate(frame)] -= 0.15
    return c.render(dither=0.5, grain=0.2, seed=212604)


@tex("door_drawbridge", "Drawbridge", "door", "medieval fantasy", "door drawbridge castle planks chains iron raised",
     "doors")
def door_drawbridge():
    """A raised drawbridge: heavy planks, iron cross-straps and the two lifting chains."""
    r = rng(212700)
    c = Canvas("oak_dark")
    plank_leaf(c, r, 212701, np.ones((S, S), bool), 6, 0, S, "oak_dark", 0.07)
    for y in (12, 48):
        strap(c, 0, y, S, 4, "iron_black", 8, 212702 + y)
    for x in (6, 57):
        ch = (np.abs(XX - x) <= 1) & (YY < 14)
        link = ch & (((YY % 4) < 3) & ((XX == x) | ((YY % 4) == 0)))
        c.paint(ch, "iron_black")
        c.shade[ch] = np.where((YY % 4) == 1, 0.25, 0.65)[ch]
        c.shade[shift(ch, 1, 1) & ~ch] -= 0.2
        ring = np.abs(np.hypot(XX + 0.5 - x - 0.5, YY + 0.5 - 15) - 2) < 0.8
        c.paint(ring, "iron_black")
        c.shade[ring] = 0.6
    grime(c, 212703, 0.5, 0.35)
    return c.render(dither=0.5, grain=0.3, seed=212704)


@tex("door_temple", "Temple Doors", "door", "ancient fantasy", "door temple bronze studs ring knocker double",
     "doors")
def door_temple():
    """Tall bronze double doors studded in rows, with two ring knockers."""
    r = rng(212800)
    c = Canvas("bronze")
    c.shade = 0.52 + (fbm(4, 4, 212801) - 0.5) * 0.16
    for x0 in (2, 34):
        fielded(c, x0 + 2, 4, x0 + 26, 60, 2, 0.9)
    seam = (XX == 31) | (XX == 32)
    c.shade[seam] = np.where(XX == 31, 0.45, 0.15)[seam]
    for y in range(8, 60, 8):
        for x in (9, 17, 25, 39, 47, 55):
            stamp(c.shade, x - 1, y - 1, DOME_HEAD, DOME_SHADOW)
    for x in (24, 40):
        ring = np.abs(np.hypot(XX + 0.5 - x, YY + 0.5 - 36) - 3.5) < 0.9
        c.shade[ring] = (0.85 - (YY - 36) / 8)[ring]
        c.shade[shift(ring, 1, 1) & ~ring] -= 0.18
        stamp(c.shade, x - 1, 30, DOME_HEAD, DOME_SHADOW)
    pat = (fbm(6, 3, 212802) + (white(212803) - 0.5) * 0.3 > 0.7)
    c.paint(pat, "verdigris")
    grime(c, 212804, 0.6, 0.3)
    return c.render(dither=0.5, grain=0.25, seed=212805)


@tex("door_tomb", "Tomb Door", "door", "ancient fantasy horror", "door tomb stone carved glyphs sand ancient",
     "doors")
def door_tomb():
    """A sandstone tomb slab: a carved border, rows of picture-glyphs, sand drifted at its foot."""
    r = rng(212900)
    c = Canvas("sandstone")
    plain_noise(c, 212901, 0.58, 0.18, 0.08)
    c.shade += relief(fbm(8, 3, 212902), 0.8)
    bd = ((XX >= 4) & (XX < 60) & (YY >= 4) & (YY < 60)) & ~((XX >= 7) & (XX < 57) & (YY >= 7) & (YY < 57))
    c.shade[bd] -= 0.12
    c.shade[shift(bd, 1, 1) & ~bd] += 0.08
    glyphs = np.zeros((S, S), bool)
    for row, y in enumerate(range(11, 52, 10)):
        for x in range(11, 53, 9):
            k = int(r.integers(0, 6))
            if k == 0:
                g = disc(x + 3, y + 3, 2.6) & ~disc(x + 3, y + 3, 1.4)
            elif k == 1:
                g = Pen().poly([(x, y + 6), (x + 3, y), (x + 6, y + 6)]).mask() & ~Pen().poly([(x + 1.6, y + 5), (x + 3, y + 2.4), (x + 4.4, y + 5)]).mask()
            elif k == 2:
                g = Pen().line([(x, y + 2), (x + 2, y), (x + 4, y + 2), (x + 6, y)], width=1).line([(x, y + 5), (x + 2, y + 3), (x + 4, y + 5), (x + 6, y + 3)], width=1).mask()
            elif k == 3:
                g = rect(x + 2, y, 2, 7) | rect(x, y + 1, 6, 1)
            elif k == 4:
                g = Pen().ellipse(x, y + 1, x + 6, y + 5).mask() & ~disc(x + 3, y + 3, 1.0)
            else:
                g = rect(x, y + 4, 6, 2) | rect(x + 1, y, 1, 4) | rect(x + 4, y, 1, 4)
            glyphs |= g
    c.shade[glyphs] -= 0.2
    c.shade[shift(glyphs, 1, 1) & ~glyphs] += 0.08
    sand = YY > 56 + (fbm(4, 3, 212903, aspect=(1, 0.2)) - 0.5) * 6
    c.paint(sand, "sand")
    c.shade[sand] = (0.55 + (white(212904) - 0.5) * 0.2)[sand]
    grime(c, 212905, 0.6, 0.3)
    return c.render(dither=0.5, grain=0.3, seed=212906)


@tex("door_cellar", "Cellar Door", "door", "nature horror medieval hunting", "door cellar plank rustic z brace hinge old",
     "doors")
def door_cellar():
    """Rough board door with a Z-brace and black strap hinges, damp at the foot."""
    r = rng(213000)
    c = Canvas("wood_grey")
    plank_leaf(c, r, 213001, np.ones((S, S), bool), 4, 0, S, "wood_grey", 0.07)
    braces = rect(0, 8, S, 6) | rect(0, 50, S, 6) | Pen().poly([(4, 50), (56, 14), (62, 14), (10, 50)]).mask()
    g = wood_grain(213002, YY, 18, 7.0)
    c.paint(braces, "barn")
    c.shade[braces] = (0.6 + (g - 0.5) * 0.18)[braces]
    c.shade += emboss(braces, 0.14, 0.18, 0.3, 2) * ~braces
    for y in (9, 51):
        h = Pen().poly([(0, y + 1), (30, y + 1.5), (30, y + 2.5), (0, y + 3)]).mask()
        c.paint(h, "iron_black")
        c.shade[h] = 0.55
        c.shade[shift(h, 1, 0) & ~h] -= 0.15
    lat = rect(50, 30, 8, 2)
    c.paint(lat, "iron_black")
    c.shade[lat] = 0.6
    damp = YY > 54 + (fbm(4, 3, 213003) - 0.5) * 8
    c.shade[damp] -= 0.12
    c.paint(damp & (fbm(8, 3, 213004) > 0.6), "moss")
    grime(c, 213005, 0.55, 0.35)
    return c.render(dither=0.5, grain=0.3, seed=213006)


@tex("door_stable", "Stable Door", "door", "nature hunting urban", "door stable barn red white cross split",
     "doors")
def door_stable():
    """A red split stable door with white trim and a white cross brace on each half."""
    r = rng(213100)
    c = Canvas("barn_red")
    plank_leaf(c, r, 213101, np.ones((S, S), bool), 6, 0, S, "barn_red", 0.05)
    trim = (XX < 4) | (XX >= 60) | (YY < 4) | (YY >= 60) | ((YY >= 29) & (YY < 34))
    for y0, y1 in ((4, 29), (34, 60)):
        trim |= Pen().line([(4, y0), (59, y1 - 1)], width=4).line([(59, y0), (4, y1 - 1)], width=4).mask() & (YY >= y0) & (YY < y1)
    c.paint(trim, "trim_white")
    c.shade[trim] = (0.62 + (fbm(8, 2, 213102) - 0.5) * 0.1)[trim]
    c.shade += emboss(trim, 0.15, 0.18, 0.3) * ~trim
    c.shade[YY == 31] = 0.15
    lat = rect(52, 26, 6, 2)
    c.paint(lat, "iron_black")
    c.shade[lat] = 0.6
    peel(c, 213103, 0.8, "wood_grey", 0.5)
    grime(c, 213104, 0.55, 0.35)
    return c.render(dither=0.5, grain=0.3, seed=213105)


@tex("door_castle_gate", "Castle Gate", "door", "medieval fantasy", "door gate castle oak studs iron bands heavy",
     "doors")
def door_castle_gate():
    """Massive oak gate leaves crossed by iron bands and studded with nail heads."""
    r = rng(213200)
    c = Canvas("oak_dark")
    plank_leaf(c, r, 213201, np.ones((S, S), bool), 8, 0, S, "oak_dark", 0.06)
    seam = (XX == 31) | (XX == 32)
    c.shade[seam] = 0.1
    for y in (6, 28, 52):
        strap(c, 0, y, S, 5, "iron_black", 0, 213202 + y)
    for y in range(13, 50, 8):
        if 26 <= y <= 34:
            continue
        for x in range(4, S, 8):
            stamp(c.shade, x, y, RIVET_HEAD, RIVET_SHADOW)
            c.paint(rect(x, y, 2, 2), "iron_black")
    for x in (26, 38):
        ring = np.abs(np.hypot(XX + 0.5 - x, YY + 0.5 - 40) - 3) < 0.8
        c.paint(ring, "iron_black")
        c.shade[ring] = (0.7 - (YY - 40) / 8)[ring]
    grime(c, 213203, 0.5, 0.35)
    return c.render(dither=0.5, grain=0.3, seed=213204)


@tex("door_industrial", "Industrial Door", "door", "industrial", "door industrial yellow steel hazard window heavy",
     "doors")
def door_industrial():
    """Safety-yellow steel door: a wired window, heavy hinges and a hazard kick plate."""
    r = rng(213300)
    c = Canvas("door_yellow")
    c.shade = 0.56 + (fbm(4, 4, 213301) - 0.5) * 0.12
    door_jamb(c, "door_dark", 3, True, 213302)
    win = rect(22, 9, 20, 14)
    c.paint(win, "wired_glass")
    c.shade[win] = (0.42 + (fbm(3, 3, 213303) - 0.5) * 0.15)[win]
    wire = win & (((XX - 22) % 5 == 2) | ((YY - 9) % 5 == 2))
    c.paint(wire, "wire")
    c.shade[wire] = 0.6
    inset(c, win, 0.25, 0.0)
    tr = dilate(win) & ~win
    c.paint(tr, "door_dark")
    c.shade[tr] = 0.5
    kick = rect(3, 50, 58, 10)
    hazard_paint(c, kick, 213304, 10, 0.75)
    c.shade += emboss(kick, 0.15, 0.2, 0.0)
    for y in (12, 40):
        h = rect(3, y, 4, 9)
        c.paint(h, "door_dark")
        c.shade[h] = 0.55
        c.shade += emboss(h, 0.2, 0.2, 0.25)
    lever(c, 54, 32, "chrome")
    chip_paint(c, ~kick & ~dilate(dilate(win)), 213305, 0.86, np.where(YY > 44, 0.06, 0.0), "steel", True)
    grime(c, 213306, 0.55, 0.35)
    return c.render(dither=0.45, grain=0.22, seed=213307)


# ---------------------------------------------------------------------------
# Windows (category wall). The Window tool cuts a see-through opening and the
# wall texture frames it; these are wall pieces painted as windows of every kind.
# ---------------------------------------------------------------------------

PAL.update({
    "day_sky":      ramp("3a5a7a 4e7298 668cb4 86a8cc a8c4de cadcec", 8),
    "cloud":        ramp("8a96a2 a6b0ba c2cad0 d8dde0", 4),
    "curtain_red":  ramp("2a0608 460c10 641418 82201e 9a3026 aa4030", 7),
    "curtain_cream": ramp("5a5040 7a6e58 988c72 b2a68a c4b89c", 6),
    "lace":         ramp("7a786e 9a978c b6b3a6 cac7b8", 4),
    "room_warm":    ramp("2a1a0c 46301a 6a4a26 96703a c4a060 e8cc90", 8),
    "lead":         ramp("0e0f10 1a1b1d 26282b 34363a", 4),
    "sg_red":       ramp("3a0808 701410 a82818 d84830 f08060", 5),
    "sg_blue":      ramp("0a1440 142668 1e3c96 3a5cc4 7090e4", 5),
    "sg_gold":      ramp("4a3008 7a5410 b08418 dcb030 f4dc70", 5),
    "sg_green":     ramp("0a2a10 14481c 1e6a2a 3a9440 70c070", 5),
    "sg_purple":    ramp("240a34 401458 5e2280 8240a8 aa70cc", 5),
    "brick_yellow": ramp("3e3220 5a4a30 766240 8e7a52 a29064 b0a074", 8),
    "pvc":          ramp("62625c 828279 a2a198 bcbbb0 cccbc0 d6d5ca", 8),
    "membrane":     ramp("2a1a08 4a3010 6e4c18 9a7024 c49a3a e2c060 f4e09a", 9),
    "space2":        ramp("04050a 080a14 0e1020 161a30 222844", 5),
    "nebula":       ramp("200a2a 3a1248 5a1e66 7e3488 a45aa8", 5),
    "planet2":       ramp("1a2a40 2a4462 3a6084 5a84a4 8ab0c8", 5),
    "neon_pink":    ramp("3a0a2a 6a1048 a01c6a d4388e f474b4 ffb4d8", 6),
    "shutter_green": ramp("142218 1e3424 2a4632 385a40 486e4e 588058", 7),
    "leaves_dead":  ramp("2a1a0c 46301a 624422 7e5a2e 967040", 5),
})


def win_opening(c, ox, oy, ow, oh, fw, name, mull_x=(), mull_y=(), mw=2, seed=5):
    """A framed opening: outer frame `fw` px, mullions at mull_x / mull_y.
    Returns (frame mask, pane mask, opening mask). Panes are left to the caller."""
    outer = rect(ox, oy, ow, oh)
    inner = rect(ox + fw, oy + fw, ow - 2 * fw, oh - 2 * fw)
    frame = outer & ~inner
    for x in mull_x:
        frame |= rect(x, oy, mw, oh) & outer
    for y in mull_y:
        frame |= rect(ox, y, ow, mw) & outer
    panes = outer & ~frame
    c.paint(frame, name)
    c.shade[frame] = (0.6 + (fbm(8, 2, seed) - 0.5) * 0.1)[frame]
    c.shade += emboss(frame, hi=0.18, lo=0.2) * frame
    return frame, panes, outer


def finish_opening(c, frame, panes, outer, reveal=0.3):
    """Shadows: the frame into the panes and the wall reveal onto the frame."""
    c.shade += emboss(frame, 0, 0, cast=0.22) * panes
    c.shade += emboss(~outer, 0, 0, cast=reveal, cast_len=2) * outer


def day_view(c, m, seed, horizon=0.75):
    """Daylight sky with soft clouds inside mask `m`, brighter low down."""
    ys = np.nonzero(m.any(1))[0]
    y0, y1 = (ys.min(), ys.max()) if len(ys) else (0, S - 1)
    t = (YY - y0) / max(1, y1 - y0)
    c.paint(m, "day_sky")
    c.shade[m] = (0.4 + t * 0.35 + (fbm(3, 3, seed) - 0.5) * 0.08)[m]
    cl = m & (fbm(4, 4, seed + 1, aspect=(1, 0.5)) + (BAYER - 0.5) * 0.15 > 0.6)
    c.paint(cl, "cloud")
    c.shade[cl] = (0.5 + fbm(8, 2, seed + 2) * 0.4)[cl]


def glints(c, m, period=24, amount=0.22, k=1.0):
    gl = m & (((XX - YY * k) % period < 2) | ((XX - YY * k) % period == 4))
    c.shade[gl] += amount


def sill(c, x, y, w, h=3, name="conc_patch", seed=9):
    m = rect(x, y, w, h)
    c.paint(m, name)
    c.shade[m] = (0.58 + (fbm(8, 3, seed) - 0.5) * 0.12)[m]
    c.shade[y, x:x + w] = 0.85
    c.shade += emboss(m, 0.1, 0.2, cast=0.35, cast_len=2)
    return m


def plaster_wall(c, seed, base=0.62, name="plaster"):
    c.paint(np.ones((S, S), bool), name)
    c.shade = base + (fbm(4, 4, seed) - 0.5) * 0.14 + (fbm(16, 2, seed + 1) - 0.5) * 0.05
    c.shade += relief(fbm(8, 3, seed + 2), 0.5)


def castle_stone(c, r, seed, name="field_grey"):
    """Big squared grey castle stone in 16 px courses (shared by gothic windows and castle walls)."""
    bid, ux, uy, bw, bh, n = course_layout(r, [16, 16, 16, 16], [20, 24, 28, 32])
    face, ed = block_faces(ux, uy, bw, bh, 1)
    c.paint(face, name)
    c.paint(~face, "mortar_dark")
    fc = dress_stone(c, r, seed, bid, n, face, ed, base=0.55, bevel=2.5, tone=0.07, rough=0.35, chip=0.7)
    specks(c, seed + 7, 0.04, 0.14, fc)
    return fc


def leaded(c, m, cells, seed, palettes, glow=0.15):
    """Stained glass: voronoi pieces of coloured glass inside `m`, lead between them."""
    cid, d1, d2 = cells
    pick = rng(seed).integers(0, len(palettes), int(cid.max()) + 1)
    tone = rng(seed + 1).normal(0, 0.08, int(cid.max()) + 1)
    for k, name in enumerate(palettes):
        c.paint(m & (pick[cid] == k), name)
    c.shade[m] = (0.55 + tone[cid] + (fbm(6, 3, seed + 2) - 0.5) * 0.2 + glow)[m]
    lead = m & ((d2 - d1) < 1.1)
    c.paint(lead, "lead")
    c.shade[lead] = 0.5
    return lead


@tex("wall_win_sash", "Sash Window", "wall", "urban classic horror", "window glass sash brick daylight white frame",
     "windows")
def wall_win_sash():
    """An old timber sash window in red brick, four panes onto a daytime sky."""
    r = rng(220100)
    c = Canvas("mortar_light")
    red_brick(c, r, 220101)
    grime(c, 220102, 0.6, 0.35)
    frame, panes, outer = win_opening(c, 12, 6, 40, 44, 3, "trim_white", (31,), (27,), 2, 220103)
    day_view(c, panes, 220104)
    glints(c, panes)
    finish_opening(c, frame, panes, outer)
    c.shade[(YY == 26) & panes] -= 0.1
    lintel = rect(10, 2, 44, 4)
    c.paint(lintel, "limestone")
    c.shade[lintel] = (0.6 + (fbm(8, 2, 220105) - 0.5) * 0.1)[lintel]
    c.shade += emboss(lintel, 0.15, 0.2, 0.3)
    sill(c, 9, 50, 46, 4, "limestone", 220106)
    peel(c, 220107, 0.82, "wood_grey", 0.45, frame)
    return c.render(dither=0.5, grain=0.25, seed=220108)


@tex("wall_win_modern", "Double-Glazed Window", "wall", "urban", "window glass double pane modern pvc white render",
     "windows")
def wall_win_modern():
    """A modern white uPVC window, two tilt-and-turn panes, set in grey render."""
    r = rng(220200)
    c = Canvas("conc_beige")
    plaster_wall(c, 220201, 0.6, "conc_beige")
    frame, panes, outer = win_opening(c, 10, 8, 44, 40, 4, "pvc", (30,), (), 4, 220202)
    day_view(c, panes, 220203)
    sash = (dilate(panes) & ~panes) & outer
    c.shade[sash] -= 0.08
    glints(c, panes, 20)
    sp = panes & ((XX == 14) | (XX == 49) | (YY == 12) | (YY == 43))
    c.paint(sp, "mullion")
    c.shade[sp] = 0.45
    finish_opening(c, frame, panes, outer)
    hd = rect(26, 26, 2, 5)
    c.paint(hd, "pvc")
    c.shade[hd] = 0.9
    sill(c, 8, 48, 48, 3, "mullion", 220204)
    grime(c, 220205, 0.6, 0.25)
    return c.render(dither=0.4, grain=0.18, seed=220206)


@tex("wall_win_office", "Office Windows", "wall", "urban", "window glass office ribbon aluminium panel city",
     "windows")
def wall_win_office():
    """A ribbon of aluminium-framed office glazing over a grey spandrel panel."""
    r = rng(220300)
    c = Canvas("conc_cool")
    plain_noise(c, 220301, 0.56, 0.14, 0.05)
    c.shade[YY == 52] = 0.25
    c.shade[YY == 53] += 0.1
    frame, panes, outer = win_opening(c, 0, 8, 64, 38, 2, "mullion", (0, 21, 42), (), 3, 220302)
    view = 0.65 - (YY - 10) / 36 * 0.2
    bld = ((XX % 21) > 4) & ((XX % 21) < 14) & (YY > 20 + (XX // 21) * 4)
    c.paint(panes, "day_sky")
    c.shade[panes] = np.where(bld, 0.32 + ((YY % 4 == 0) | (XX % 3 == 0)) * 0.08, view)[panes]
    c.paint(panes & bld, "sky_refl")
    glints(c, panes, 28, 0.18)
    finish_opening(c, frame, panes, outer, 0.2)
    st = rain_streaks(r, 6, 220303, ys=(46,), lmin=4, lmax=10)
    c.shade -= st * 0.12
    return c.render(dither=0.4, grain=0.15, seed=220304)


@tex("wall_win_apartment", "Apartment Window", "wall", "urban horror", "window apartment yellow brick net curtain lit evening",
     "windows")
def wall_win_apartment():
    """Yellow-brick wall with a lit apartment window behind net curtains."""
    r = rng(220400)
    c = Canvas("mortar")
    bid, face, ux, uy = brick_layout(yoff=1)
    t = r.normal(0, 0.06, int(bid.max()) + 1)
    c.paint(face, "brick_yellow")
    c.shade = np.where(face, 0.55 + t[bid], 0.5) + (fbm(8, 3, 220401) - 0.5) * 0.14
    c.shade += emboss(face, 0.14, 0.18, 0.28)
    grime(c, 220402, 0.55, 0.4)
    frame, panes, outer = win_opening(c, 14, 8, 36, 40, 3, "frame_paint", (31,), (), 2, 220403)
    c.paint(panes, "room_warm")
    c.shade[panes] = (0.55 + (fbm(3, 3, 220404) - 0.5) * 0.15 - (YY - 8) / 40 * 0.15)[panes]
    lamp = disc(24, 18, 3) & panes
    c.shade[lamp] = 0.95
    net = panes & (YY > 22)
    c.paint(net, "lace")
    weave = ((XX + YY) % 3 == 0) | ((XX - YY) % 3 == 0)
    c.shade[net] = (0.45 + weave * 0.18 + np.sin(XX * 1.3) * 0.05)[net]
    c.shade[net & (YY == 23)] = 0.75
    finish_opening(c, frame, panes, outer)
    sill(c, 12, 48, 40, 3, "conc_patch", 220405)
    return c.render(dither=0.45, grain=0.2, seed=220406)


@tex("wall_win_hotel", "Hotel Window", "wall", "urban horror", "window hotel curtain drapes red night city",
     "windows")
def wall_win_hotel():
    """A tall hotel window at night, heavy red drapes pulled half across."""
    r = rng(220500)
    c = Canvas("wallpaper")
    c.shade = 0.55 + (fbm(4, 4, 220501) - 0.5) * 0.1
    stripe = (XX % 8 < 1)
    c.shade[stripe] -= 0.08
    frame, panes, outer = win_opening(c, 10, 4, 44, 52, 3, "walnut", (31,), (), 2, 220502)
    c.paint(panes, "night")
    c.shade[panes] = (0.25 + (YY - 4) / 52 * 0.4)[panes]
    x = 11
    while x < 53:
        w = int(r.integers(3, 7))
        top = 54 - int(r.integers(8, 30))
        b = rect(x, top, w, 56 - top) & panes
        c.paint(b, "night_bld")
        c.shade[b] = 0.45
        lit = b & ((XX - x) % 2 == 1) & ((YY - top) % 3 == 1) & (white(220503 + x) < 0.3)
        c.paint(lit, "win_lit")
        c.shade[lit] = 0.8
        x += w
    finish_opening(c, frame, panes, outer)
    folds = np.sin(XX * 1.4) * 0.5 + 0.5
    drape = ((XX < 22) | (XX >= 44)) & (YY < 60)
    drape &= ~(((XX >= 18) & (XX < 22)) & (YY > 30 + (XX - 18) * 3)) & ~(((XX >= 44) & (XX < 48)) & (YY > 30 + (47 - XX) * 3))
    c.paint(drape, "curtain_red")
    c.shade[drape] = (0.35 + folds * 0.35 + (fbm(8, 2, 220504) - 0.5) * 0.06)[drape]
    c.shade += emboss(drape, 0.0, 0.0, 0.3, 2) * ~drape
    rod = rect(0, 2, S, 2)
    c.paint(rod, "brass")
    c.shade[rod] = np.where(YY == 2, 0.85, 0.5)[rod]
    return c.render(dither=0.45, grain=0.2, seed=220505)


@tex("wall_win_hospital", "Hospital Window", "wall", "horror urban", "window hospital wired frosted green glass",
     "windows")
def wall_win_hospital():
    """Pale green hospital wall, a steel window with frosted lower panes and wired glass."""
    r = rng(220600)
    c = Canvas("hosp_plaster")
    plaster_wall(c, 220601, 0.62, "hosp_plaster")
    frame, panes, outer = win_opening(c, 12, 8, 40, 38, 3, "hosp_trim", (31,), (26,), 2, 220602)
    top = panes & (YY < 26)
    low = panes & (YY >= 26)
    day_view(c, top, 220603)
    c.paint(low, "wired_glass")
    c.shade[low] = (0.62 + (fbm(6, 3, 220604) - 0.5) * 0.15)[low]
    wire = low & (((XX - 12) % 5 == 2) | ((YY - 8) % 5 == 2))
    c.paint(wire, "wire")
    c.shade[wire] = 0.6
    glints(c, top, 20)
    finish_opening(c, frame, panes, outer)
    sill(c, 10, 46, 44, 3, "hosp_trim", 220605)
    st = rain_streaks(r, 6, 220606, ys=(49,), lmin=6, lmax=14)
    c.paint((st + (BAYER - 0.5) * 0.3 > 0.55), "hosp_stain")
    c.shade -= st * 0.12
    grime(c, 220607, 0.55, 0.35)
    return c.render(dither=0.45, grain=0.2, seed=220608)


@tex("wall_win_lab", "Laboratory Window", "wall", "scifi horror", "window lab glass observation white panel tank",
     "windows")
def wall_win_lab():
    """White lab panels around a wide sealed window onto a dim room with a glowing tank."""
    r = rng(220700)
    c = Canvas("lab")
    c.shade = 0.66 + (fbm(4, 4, 220701) - 0.5) * 0.06
    c.shade[(XX % 32) == 0] = 0.35
    c.shade[(YY == 58)] = 0.35
    frame, panes, outer = win_opening(c, 4, 10, 56, 32, 3, "lab_rail", (), (), 2, 220702)
    c.paint(panes, "lobby")
    c.shade[panes] = (0.3 + (fbm(3, 3, 220703) - 0.5) * 0.12)[panes]
    tank = rect(36, 17, 9, 22) & panes
    c.paint(tank, "glow_green")
    c.shade[tank] = (0.55 + np.sin((XX - 36) / 9 * math.pi) * 0.25)[tank]
    c.shade[panes & (np.abs(XX - 40) < 9) & ~tank] += 0.06
    bench = rect(7, 32, 24, 3) & panes
    c.shade[bench] = 0.45
    glints(c, panes, 26, 0.2)
    finish_opening(c, frame, panes, outer, 0.2)
    c.shade[frame & (YY == 41)] = 0.85
    return c.render(dither=0.4, grain=0.15, seed=220704)


@tex("wall_glass_oneway", "One-Way Mirror", "wall", "urban horror military", "window glass mirror one way observation interrogation",
     "windows")
def wall_glass_oneway():
    """A mirrored observation pane in an interrogation room wall: you see yourself, not them."""
    r = rng(220800)
    c = Canvas("conc_cool")
    plain_noise(c, 220801, 0.5, 0.16, 0.06)
    frame, panes, outer = win_opening(c, 2, 8, 60, 36, 3, "door_dark", (), (), 2, 220802)
    c.paint(panes, "brushed")
    c.shade[panes] = (0.5 - (YY - 8) / 36 * 0.16 + (fbm(3, 3, 220803) - 0.5) * 0.06)[panes]
    lamp = panes & (YY < 16) & (np.abs(XX - 32) < 7) & (YY > 11)
    c.shade[lamp] += 0.3
    c.shade[panes & (np.abs(XX - 32) < 1) & (YY <= 11)] -= 0.15
    table = panes & (YY > 32) & (np.abs(XX - 30) < 18)
    c.shade[table] -= 0.16
    chair = panes & (np.abs(XX - 14) < 3) & (YY > 26) & (YY < 41)
    c.shade[chair] -= 0.12
    glints(c, panes, 34, 0.14, 0.6)
    finish_opening(c, frame, panes, outer, 0.25)
    return c.render(dither=0.4, grain=0.15, seed=220804)


@tex("wall_win_armored", "Bulletproof Window", "wall", "military urban industrial", "window bulletproof armored glass thick bolts",
     "windows")
def wall_win_armored():
    """A small thick armoured pane, its green edge showing, held by a heavily bolted frame."""
    r = rng(220900)
    c = Canvas("concrete")
    plain_concrete(c, r, 220901)
    plate = rect(12, 10, 40, 34)
    c.paint(plate, "sec_steel")
    c.shade[plate] = (0.5 + (fbm(8, 2, 220902) - 0.5) * 0.1)[plate]
    c.shade += emboss(plate, 0.2, 0.22, 0.3, 2)
    pane = rect(19, 16, 26, 22)
    edge = pane & ~rect(22, 19, 20, 16)
    c.paint(pane, "wired_glass")
    c.shade[edge] = (0.6 - (XX - 19) / 40)[edge]
    inner = rect(22, 19, 20, 16)
    c.paint(inner, "glass")
    c.shade[inner] = (0.3 + (fbm(3, 3, 220903) - 0.5) * 0.1)[inner]
    glints(c, inner, 16, 0.25)
    inset(c, pane, 0.3, 0.0)
    for x in (14, 30, 47):
        for y in (12, 40):
            stamp(c.shade, x, y, BOLT_HEAD, BOLT_SHADOW)
    for y in (24,):
        for x in (14, 47):
            stamp(c.shade, x, y, BOLT_HEAD, BOLT_SHADOW)
    st = rain_streaks(r, 4, 220904, ys=(44,), lmin=4, lmax=12, wmax=2)
    c.paint((st + (BAYER - 0.5) * 0.3 > 0.55), "rust_stain")
    return c.render(dither=0.45, grain=0.2, seed=220905)


@tex("wall_win_broken", "Broken Window", "wall", "horror postapoc urban", "window broken glass smashed shards dark",
     "windows")
def wall_win_broken():
    """A smashed window: jagged shards left in the frame, darkness beyond."""
    r = rng(221000)
    c = Canvas("mortar_dark")
    grey_brick(c, r, 221001)
    grime(c, 221002, 0.5, 0.45)
    frame, panes, outer = win_opening(c, 12, 8, 40, 40, 3, "frame_paint", (31,), (27,), 2, 221003)
    c.paint(panes, "glass")
    c.shade[panes] = (0.32 + (fbm(3, 3, 221004) - 0.5) * 0.1)[panes]
    glints(c, panes, 18, 0.25)
    holes = np.zeros((S, S), bool)
    for cx, cy, rad in ((22, 18, 7), (41, 37, 8), (44, 14, 4), (20, 40, 5)):
        pts = []
        for k in range(14):
            a = k / 14 * 2 * math.pi
            rr = rad * (1.0 if k % 2 == 0 else r.uniform(0.25, 0.6))
            pts.append((cx + math.cos(a) * rr * 1.2, cy + math.sin(a) * rr))
        holes |= Pen().poly(pts).mask()
    holes &= panes
    c.paint(holes, "void")
    c.shade[holes] = (0.12 + (fbm(3, 3, 221005) - 0.5) * 0.1)[holes]
    edge = dilate(holes) & ~holes & panes
    c.shade[edge] += 0.25
    for cx, cy in ((22, 18), (41, 37)):
        for k in range(4):
            a = r.uniform(0, 6.28)
            m = crack(r, cx + math.cos(a) * 7, cy + math.sin(a) * 6, 8, a, 0.2, 0.0) & panes & ~holes
            c.shade[m] += 0.3
    finish_opening(c, frame, panes, outer)
    chip_paint(c, frame, 221006, 0.75, None, "wood_grey", False)
    sill(c, 10, 48, 44, 3, "conc_patch", 221007)
    shards = (white(221008) < 0.05) & (YY == 47) & (XX > 12) & (XX < 52)
    c.shade[shards] = 0.9
    return c.render(dither=0.45, grain=0.25, seed=221009)


@tex("wall_win_boarded", "Boarded Window", "wall", "horror postapoc urban", "window boarded planks nailed abandoned",
     "windows")
def wall_win_boarded():
    """A window nailed over with weathered boards, dark gaps between them."""
    r = rng(221100)
    c = Canvas("mortar_light")
    red_brick(c, r, 221101)
    grime(c, 221102, 0.5, 0.45)
    outer = rect(10, 8, 44, 42)
    c.paint(outer, "void")
    c.shade[outer] = 0.1
    st = np.zeros((S, S))
    boards = [(8, 9, 7, 0.03), (8, 18, 8, -0.04), (8, 30, 6, 0.0), (8, 39, 9, 0.05)]
    for k, (x0, y0, h, tilt) in enumerate(boards):
        b = Pen().poly([(x0, y0), (x0 + 48, y0 + tilt * 48), (x0 + 48, y0 + h + tilt * 48), (x0, y0 + h)]).mask()
        g = wood_grain(221103 + k, YY - XX * tilt, 30, 6.0)
        c.paint(b, "wood_grey")
        c.shade[b] = (0.55 + (g - 0.5) * 0.2 + (fbm(8, 3, 221110 + k) - 0.5) * 0.12 + r.normal(0, 0.05))[b]
        c.shade += emboss(b, 0.14, 0.2, 0.35, 2) * ~b
        for x in (10, 52):
            y = int(y0 + h / 2 + tilt * (x - x0))
            c.mat[y, x] = mat(c, "iron")
            c.shade[y, x] = 0.85
            streak(st, r, x, y + 1, r.integers(2, 6), strength=0.8, wander=0.0)
    c.paint(st > 0.3, "rust_stain")
    sill(c, 8, 50, 48, 3, "conc_patch", 221120)
    return c.render(dither=0.5, grain=0.3, seed=221121)


@tex("wall_win_stained", "Stained Glass", "wall", "medieval fantasy horror classic", "window stained glass church colour lead lancet",
     "windows")
def wall_win_stained():
    """A pointed lancet of coloured stained glass in lead, set in grey church stone."""
    r = rng(221200)
    c = Canvas("field_grey")
    castle_stone(c, r, 221201)
    arch = Pen().poly([(18, 60), (18, 24)] + [(32 + 14 * math.cos(a), 24 - 20 * math.sin(a))
                                              for a in np.linspace(math.pi, 0, 15)] + [(46, 24), (46, 60)]).mask()
    surround = dilate(dilate(dilate(arch))) & ~arch
    c.paint(surround, "limestone")
    c.shade[surround] = (0.6 + (fbm(8, 2, 221202) - 0.5) * 0.12)[surround]
    c.shade += emboss(surround, 0.15, 0.2) * surround
    cells = voronoi(6, 9, 221203, jitter=0.9, warp=3.0)
    lead = leaded(c, arch, cells, 221204, ("sg_red", "sg_blue", "sg_gold", "sg_green", "sg_purple"), 0.1)
    bars = arch & ((YY % 12) == 6)
    c.paint(bars, "lead")
    c.shade[bars] = 0.35
    c.shade += emboss(~arch, 0, 0, cast=0.3, cast_len=2) * arch
    return c.render(dither=0.4, grain=0.2, seed=221205)


@tex("wall_win_gothic", "Gothic Windows", "wall", "medieval fantasy horror", "window gothic lancet pair diamond leaded stone",
     "windows")
def wall_win_gothic():
    """Twin pointed lancets of diamond-leaded clear glass under one stone hood."""
    r = rng(221300)
    c = Canvas("field_grey")
    castle_stone(c, r, 221301)
    pen = Pen()
    for cx in (22, 42):
        pen.poly([(cx - 7, 60), (cx - 7, 26)] + [(cx + 7 * math.cos(a), 26 - 12 * math.sin(a))
                                                  for a in np.linspace(math.pi, 0, 11)] + [(cx + 7, 26), (cx + 7, 60)])
    arch = pen.mask()
    hood = dilate(dilate(arch)) & ~arch
    c.paint(hood, "limestone")
    c.shade[hood] = (0.62 + (fbm(8, 2, 221302) - 0.5) * 0.1)[hood]
    c.shade += emboss(hood, 0.15, 0.2) * hood
    c.paint(arch, "glass")
    c.shade[arch] = (0.38 + (fbm(3, 3, 221303) - 0.5) * 0.12 + (YY < 30) * 0.06)[arch]
    lat = arch & (((XX + YY) % 6 == 0) | ((XX - YY) % 6 == 0))
    c.paint(lat, "lead")
    c.shade[lat] = 0.45
    glints(c, arch, 20, 0.15)
    c.shade += emboss(~arch, 0, 0, cast=0.3, cast_len=2) * arch
    quat = disc(32, 10, 3.2) & ~disc(32, 10, 1.6)
    c.shade[quat] -= 0.2
    return c.render(dither=0.45, grain=0.2, seed=221304)


@tex("wall_win_rose", "Rose Window", "wall", "medieval fantasy classic", "window rose cathedral stained glass round church",
     "windows")
def wall_win_rose():
    """A round cathedral rose window: petals of coloured glass in stone tracery."""
    r = rng(221400)
    c = Canvas("limestone")
    castle_stone(c, r, 221401, "limestone")
    d = np.hypot(XX + 0.5 - 32, YY + 0.5 - 32)
    a = np.arctan2(YY + 0.5 - 32, XX + 0.5 - 32)
    win = d < 27
    rim = (d >= 27) & (d < 30)
    c.paint(rim, "limestone")
    c.shade[rim] = (0.7 - (YY - 32) / 80)[rim]
    seg = ((a + math.pi) / (2 * math.pi) * 12).astype(int) % 12
    ring = (d > 12).astype(int) + (d > 20).astype(int)
    cid = seg * 3 + ring
    pal = ("sg_blue", "sg_red", "sg_gold", "sg_blue", "sg_purple", "sg_green")
    pick = (seg + ring * 2) % len(pal)
    for k, name in enumerate(pal):
        c.paint(win & (pick == k), name)
    petal = np.cos((a * 12) / 2) ** 2
    c.shade[win] = (0.5 + petal * 0.25 + (fbm(6, 3, 221402) - 0.5) * 0.15)[win]
    lead = win & ((np.abs(((a + math.pi) / (2 * math.pi) * 12) % 1 - 0.5) > 0.44) | (np.abs(d - 12) < 0.8) | (np.abs(d - 20) < 0.8))
    tr = win & ((np.abs(((a + math.pi) / (2 * math.pi) * 12 + 0.5) % 1 - 0.5) > 0.46) & (d > 6)) | (d < 4)
    c.paint(lead, "lead")
    c.shade[lead] = 0.35
    c.paint(tr, "limestone")
    c.shade[tr] = 0.6
    c.shade += emboss(~win | tr, 0, 0, cast=0.25) * (win & ~tr)
    return c.render(dither=0.4, grain=0.2, seed=221403)


@tex("wall_win_prison", "Prison Window", "wall", "horror military", "window prison barred small cell concrete high",
     "windows")
def wall_win_prison():
    """A small barred slot high in a stained concrete cell wall."""
    r = rng(221500)
    c = Canvas("concrete")
    plain_concrete(c, r, 221501)
    grime(c, 221502, 0.5, 0.45)
    op = rect(20, 6, 24, 14)
    day_view(c, op, 221503)
    c.shade[op] -= 0.1
    c.shade += emboss(~op, 0, 0, cast=0.4, cast_len=3) * op
    bar = op & ((XX - 20) % 6 >= 3) & ((XX - 20) % 6 < 5)
    c.paint(bar, "iron")
    c.shade[bar] = cyl(((XX - 20) % 6 - 3.5) / 1.2)[bar] * 0.85
    st = np.zeros((S, S))
    for x in range(23, 44, 6):
        streak(st, r, x + 1, 20, r.integers(5, 12), width=1, strength=0.7, wander=0.1)
    c.paint((st + (BAYER - 0.5) * 0.3 > 0.55), "rust_stain")
    c.shade -= st * 0.1
    lip = rect(18, 20, 28, 2)
    c.shade[lip] += 0.15
    marks = np.zeros((S, S), bool)
    for k in range(4):
        marks |= rect(10 + k * 2, 40, 1, 6)
    marks |= Pen().line([(9, 45), (17, 41)], width=1).mask()
    c.shade[marks] -= 0.2
    return c.render(dither=0.5, grain=0.35, seed=221504)


@tex("wall_win_basement", "Basement Window", "wall", "urban horror", "window basement cellar low dirty leaves concrete",
     "windows")
def wall_win_basement():
    """A wide low basement window up under the ceiling, grimy, with dead leaves against the glass."""
    r = rng(221600)
    c = Canvas("concrete")
    plain_concrete(c, r, 221601)
    grime(c, 221602, 0.5, 0.45)
    frame, panes, outer = win_opening(c, 6, 2, 52, 16, 2, "frame_paint", (31,), (), 2, 221603)
    day_view(c, panes, 221604)
    soil = panes & (YY > 11 + (fbm(4, 2, 221605) - 0.5) * 4)
    c.paint(soil, "earth")
    c.shade[soil] = (0.4 + (white(221606) - 0.5) * 0.2)[soil]
    lv = soil & (fbm(16, 2, 221607) > 0.6)
    c.paint(lv, "leaves_dead")
    c.shade[lv] = (0.5 + white(221608) * 0.3)[lv]
    dirt = panes & (fbm(6, 3, 221609) > 0.5)
    c.shade[dirt] -= 0.12
    finish_opening(c, frame, panes, outer)
    st = rain_streaks(r, 8, 221610, ys=(18,), lmin=10, lmax=30)
    c.shade -= st * 0.2
    return c.render(dither=0.5, grain=0.3, seed=221611)


@tex("wall_win_subway", "Subway Car Windows", "wall", "urban horror", "window subway train car metal tunnel",
     "windows")
def wall_win_subway():
    """The side of a stainless subway car: fluted panels and a window onto the black tunnel."""
    r = rng(221700)
    c = Canvas("brushed")
    c.shade = 0.55 + np.where(YY > 44, np.where(XX % 4 < 2, 0.06, -0.06), 0) + (fbm(2, 5, 221701, aspect=(4, 0.25)) - 0.5) * 0.1
    band = (YY >= 41) & (YY < 44)
    c.paint(band, "btn_blue")
    c.shade[band] = 0.5
    frame, panes, outer = win_opening(c, 4, 8, 56, 28, 3, "rubber_seal", (31,), (), 2, 221702)
    c.paint(panes, "void")
    c.shade[panes] = (0.18 + (fbm(3, 3, 221703) - 0.5) * 0.1)[panes]
    lights = panes & (np.abs(YY - 18) < 1) & ((XX % 16) < 7)
    c.paint(lights, "lamp")
    c.shade[lights] = 0.7
    glints(c, panes, 22, 0.18)
    finish_opening(c, frame, panes, outer, 0.15)
    for x in range(2, S, 8):
        stamp(c.shade, x, 4, RIVET_HEAD, RIVET_SHADOW)
        stamp(c.shade, x, 38, RIVET_HEAD, RIVET_SHADOW)
    grime(c, 221704, 0.55, 0.3)
    return c.render(dither=0.4, grain=0.15, seed=221705)


@tex("wall_win_space", "Viewport Window", "wall", "scifi", "window space stars nebula planet ship observation",
     "windows")
def wall_win_space():
    """A wide viewport in a dark hull, struts across it, stars, a nebula and a planet's limb."""
    r = rng(221800)
    c = Canvas("scifi_dark")
    c.shade = 0.5 + (fbm(4, 4, 221801) - 0.5) * 0.1
    c.shade[(YY % 32) == 0] = 0.2
    frame, panes, outer = win_opening(c, 2, 6, 60, 44, 3, "scifi_light", (21, 42), (), 2, 221802)
    c.paint(panes, "space2")
    c.shade[panes] = 0.3
    neb = panes & (fbm(3, 5, 221803) > 0.55)
    c.paint(neb, "nebula")
    c.shade[neb] = (0.3 + (fbm(3, 5, 221803) - 0.55) * 1.6)[neb]
    pd = np.hypot(XX + 0.5 - 50, YY + 0.5 - 70)
    pl = panes & (pd < 30)
    c.paint(pl, "planet2")
    c.shade[pl] = (0.25 + np.clip(1 - (XX - 30) / 40, 0, 1) * 0.6 + (fbm(4, 3, 221804, aspect=(1, 0.3)) - 0.5) * 0.2)[pl]
    stars = panes & ~pl & (white(221805) < 0.025)
    c.paint(stars, "light_panel")
    c.shade[stars] = 0.7 + white(221806)[stars] * 0.3
    finish_opening(c, frame, panes, outer, 0.2)
    strip = rect(2, 52, 60, 2)
    c.paint(strip, "glow_cyan")
    c.shade[strip] = 0.7
    return c.render(dither=0.4, grain=0.12, seed=221807)


@tex("wall_win_alien", "Alien Membrane", "wall", "scifi horror", "window alien membrane organic glow veins flesh",
     "windows")
def wall_win_alien():
    """A translucent amber membrane stretched in a ribbed fleshy socket, veins showing in the light."""
    r = rng(221900)
    c = Canvas("alien_flesh")
    c.shade = 0.45 + (fbm(4, 4, 221901) - 0.5) * 0.25 + relief(fbm(6, 4, 221902), 2.0)
    e = ((XX + 0.5 - 32) / 24) ** 2 + ((YY + 0.5 - 30) / 26) ** 2
    mem = e < 1
    lip = (e >= 1) & (e < 1.35)
    c.paint(lip, "alien_bone")
    c.shade[lip] = (0.6 - (YY - 30) / 70 + np.sin(np.arctan2(YY - 30, XX - 32) * 10) * 0.08)[lip]
    c.paint(mem, "membrane")
    c.shade[mem] = (0.75 - e * 0.35 + (fbm(5, 3, 221903) - 0.5) * 0.15)[mem]
    vein, halo = marble(221904, 2, 1, 6.0, 0.35)
    v = mem & vein
    c.paint(v, "alien_vein")
    c.shade[v] = 0.5
    c.shade[mem] -= (halo * 0.08)[mem]
    sil = mem & (np.hypot((XX - 38) / 5, (YY - 26) / 9) < 1)
    c.shade[sil] -= 0.25
    return c.render(dither=0.45, grain=0.2, seed=221905)


@tex("wall_win_blinds", "Window Blinds", "wall", "urban horror", "window blinds venetian slats office plaster",
     "windows")
def wall_win_blinds():
    """A window with venetian blinds drawn down, light leaking between the slats."""
    r = rng(222000)
    c = Canvas("drywall")
    plaster_wall(c, 222001, 0.66, "drywall")
    frame, panes, outer = win_opening(c, 10, 6, 44, 44, 3, "pvc", (), (), 2, 222002)
    day_view(c, panes, 222003)
    sl = panes & (YY < 44) & ((YY - 9) % 3 < 2)
    c.paint(sl, "enamel")
    c.shade[sl] = np.where((YY - 9) % 3 == 0, 0.72, 0.55)[sl]
    bent = sl & (np.abs(XX - 38) < 4) & (YY > 22) & (YY < 30)
    c.shade[bent] -= 0.18
    rail = panes & (YY >= 44) & (YY < 46)
    c.paint(rail, "enamel")
    c.shade[rail] = 0.6
    cord = panes & (XX == 50) & (YY > 9) & (YY < 50)
    c.paint(cord, "paper")
    c.shade[cord] = 0.5
    finish_opening(c, frame, panes, outer)
    sill(c, 8, 50, 48, 3, "pvc", 222004)
    return c.render(dither=0.4, grain=0.15, seed=222005)


@tex("wall_win_curtains", "Curtained Window", "wall", "urban classic horror nature", "window curtains closed fabric cottage",
     "windows")
def wall_win_curtains():
    """A cottage window in whitewashed wall, cream curtains drawn closed behind the panes."""
    r = rng(222100)
    c = Canvas("paint_cream")
    plaster_wall(c, 222101, 0.66, "paint_cream")
    frame, panes, outer = win_opening(c, 14, 8, 36, 38, 3, "wood_door", (31,), (26,), 2, 222102)
    folds = np.sin(XX * 1.1 + (fbm(2, 3, 222103) - 0.5) * 2) * 0.5 + 0.5
    c.paint(panes, "curtain_cream")
    c.shade[panes] = (0.35 + folds * 0.4 - (YY - 8) / 38 * 0.05)[panes]
    meet = panes & (np.abs(XX - 31.5) < 1.2)
    c.shade[meet] -= 0.2
    glints(c, panes, 22, 0.12)
    finish_opening(c, frame, panes, outer)
    sill(c, 12, 46, 40, 3, "wood_door", 222104)
    grime(c, 222105, 0.6, 0.3)
    return c.render(dither=0.45, grain=0.2, seed=222106)


@tex("wall_win_shutters", "Shuttered Window", "wall", "urban classic nature fantasy", "window shutters louvre wood green closed",
     "windows")
def wall_win_shutters():
    """Closed green louvred shutters on an old stone-and-render wall."""
    r = rng(222200)
    c = Canvas("conc_warm")
    plaster_wall(c, 222201, 0.6, "conc_warm")
    grime(c, 222202, 0.55, 0.35)
    for x0 in (12, 33):
        sh = rect(x0, 6, 19, 44)
        c.paint(sh, "shutter_green")
        c.shade[sh] = 0.55
        st = rect(x0, 6, 19, 44) & ~rect(x0 + 3, 9, 13, 38)
        c.shade[st] = (0.6 + (fbm(8, 2, 222203 + x0) - 0.5) * 0.1)[st]
        lv = sh & ~st
        c.shade[lv] = np.array([0.8, 0.6, 0.45, 0.25])[(YY - 9) % 4][lv]
        c.shade += emboss(sh, 0.15, 0.2, 0.35, 2) * ~sh
        c.shade += emboss(st, 0.1, 0.15) * st
    gap = ((XX == 31) | (XX == 32)) & (YY >= 6) & (YY < 50)
    c.paint(gap, "void")
    c.shade[gap] = 0.15
    for x in (11, 52):
        for y in (12, 42):
            hg = rect(x, y, 2, 3)
            c.paint(hg, "iron_black")
            c.shade[hg] = 0.6
    p = peel(c, 222204, 0.82, "wood_grey", 0.5, (c.mat == mat(c, "shutter_green")))
    sill(c, 10, 50, 44, 3, "limestone", 222205)
    return c.render(dither=0.45, grain=0.22, seed=222206)


@tex("wall_win_bars", "Barred Window", "wall", "urban horror medieval", "window bars iron grille security plaster",
     "windows")
def wall_win_bars():
    """A plain window behind a grid of iron security bars, rust running down the render."""
    r = rng(222300)
    c = Canvas("plaster_grim")
    plaster_wall(c, 222301, 0.62, "plaster_grim")
    frame, panes, outer = win_opening(c, 14, 8, 36, 38, 3, "frame_paint", (31,), (), 2, 222302)
    c.paint(panes, "glass")
    c.shade[panes] = (0.3 + (fbm(3, 3, 222303) - 0.5) * 0.12)[panes]
    glints(c, panes, 20)
    finish_opening(c, frame, panes, outer)
    bars = (rect(12, 6, 40, 42) & (((XX - 12) % 8 == 3) | ((XX - 12) % 8 == 4))) | (rect(12, 6, 40, 42) & ((YY == 18) | (YY == 34)))
    c.paint(bars, "iron_black")
    c.shade[bars] = np.where(((XX - 12) % 8 == 3), 0.7, 0.45)[bars]
    c.shade[bars & ((YY == 18) | (YY == 34))] = 0.6
    c.shade[shift(bars, 1, 1) & ~bars] -= 0.18
    st = np.zeros((S, S))
    for x in range(15, 52, 8):
        streak(st, r, x, 48, r.integers(6, 14), width=2, strength=0.9, wander=0.1)
    c.paint((st + (BAYER - 0.5) * 0.3 > 0.5), "rust_stain")
    c.shade -= st * 0.12
    sill(c, 12, 46, 40, 3, "conc_patch", 222304)
    return c.render(dither=0.45, grain=0.25, seed=222305)


@tex("wall_win_grille", "Ornate Window Grille", "wall", "urban classic fantasy", "window grille wrought iron scroll decorative",
     "windows")
def wall_win_grille():
    """A window behind a curly wrought-iron grille, on warm render."""
    r = rng(222400)
    c = Canvas("conc_warm")
    plaster_wall(c, 222401, 0.62, "conc_warm")
    frame, panes, outer = win_opening(c, 14, 8, 36, 38, 3, "walnut", (31,), (), 2, 222402)
    day_view(c, panes, 222403)
    glints(c, panes, 20)
    finish_opening(c, frame, panes, outer)
    pen = Pen()
    for x in (12, 51):
        pen.line([(x, 6), (x, 48)], width=2)
    for y in (6, 47):
        pen.line([(12, y), (52, y)], width=2)
    for cx in (22, 42):
        for cy in (17, 37):
            pen.ellipse(cx - 6, cy - 6, cx + 6, cy + 6)
    outer_ring = pen.mask()
    inner = Pen()
    for cx in (22, 42):
        for cy in (17, 37):
            inner.ellipse(cx - 4.6, cy - 4.6, cx + 4.6, cy + 4.6)
    g = outer_ring & ~inner.mask()
    sc = Pen()
    for cx in (22, 42):
        for cy in (17, 37):
            sc.line([(cx - 2, cy), (cx, cy - 2), (cx + 2, cy), (cx, cy + 2), (cx - 1, cy + 1)], width=1)
    g |= sc.mask()
    g |= rect(31, 6, 2, 42)
    c.paint(g, "iron_black")
    c.shade[g] = 0.55
    c.shade[g & ~shift(g, 1, 0)] += 0.2
    c.shade[shift(g, 1, 1) & ~g] -= 0.18
    sill(c, 12, 48, 40, 3, "limestone", 222404)
    return c.render(dither=0.45, grain=0.22, seed=222405)


@tex("wall_win_storefront", "Shop Window", "wall", "urban postapoc", "window shop storefront display neon glass",
     "windows")
def wall_win_storefront():
    """A big shop window: aluminium frame, lit shelves of goods and a pink neon squiggle."""
    r = rng(222500)
    c = Canvas("mullion")
    c.shade = np.full((S, S), 0.45)
    fascia = YY < 8
    c.paint(fascia, "btn_blue")
    c.shade[fascia] = (0.45 + (fbm(8, 2, 222501) - 0.5) * 0.1)[fascia]
    c.shade[YY == 7] = 0.2
    frame, panes, outer = win_opening(c, 0, 8, 64, 48, 2, "alu", (0, 40), (), 2, 222502)
    c.paint(panes, "room_warm")
    c.shade[panes] = (0.45 + (fbm(3, 3, 222503) - 0.5) * 0.1)[panes]
    for y in (22, 36, 50):
        sh = panes & (YY == y)
        c.shade[sh] = 0.8
        c.shade[panes & (YY == y + 1)] = 0.3
        for x in range(3, 62, 4):
            h = int(r.integers(3, 8))
            goods = rect(x, y - h, 3, h) & panes
            pal = ("btn_red", "btn_yellow", "btn_green", "btn_blue")[int(r.integers(0, 4))]
            c.paint(goods, pal)
            c.shade[goods] = 0.55 + r.uniform(-0.1, 0.1)
            c.shade[goods & (XX == x)] += 0.15
    neon = Pen().line([(8, 14), (12, 11), (16, 15), (20, 11), (24, 15), (28, 11)], width=1).mask() & panes
    c.paint(dilate(neon) & panes, "neon_pink")
    c.shade[dilate(neon) & panes] = 0.55
    c.shade[neon] = 0.95
    glints(c, panes, 30, 0.12)
    finish_opening(c, frame, panes, outer, 0.15)
    base = YY >= 56
    c.paint(base, "tile_black")
    c.shade[base] = 0.5
    c.shade[YY == 56] = 0.8
    return c.render(dither=0.4, grain=0.18, seed=222504)


@tex("wall_arrow_slit", "Arrow Slit", "wall", "medieval fantasy", "window arrow slit castle stone narrow loop",
     "windows")
def wall_arrow_slit():
    """A tall narrow arrow loop in castle stone, its splayed reveal stepping into darkness."""
    r = rng(222600)
    c = Canvas("field_grey")
    castle_stone(c, r, 222601)
    grime(c, 222602, 0.55, 0.35)
    splay = Pen().poly([(26, 6), (38, 6), (34, 12), (34, 54), (38, 60), (26, 60), (30, 54), (30, 12)]).mask()
    slit = rect(30, 8, 4, 50)
    rev = splay & ~slit
    c.paint(splay, "field_grey")
    c.shade[rev] = (0.45 + np.where(XX < 32, 0.15, -0.12) + (fbm(8, 2, 222603) - 0.5) * 0.1)[rev]
    c.paint(slit, "void")
    c.shade[slit] = (0.14 + (YY - 8) / 50 * 0.08)[slit]
    c.shade += emboss(~splay, 0, 0, cast=0.25) * splay
    return c.render(dither=0.5, grain=0.3, seed=222604)


@tex("wall_loophole", "Bunker Loophole", "wall", "military", "window loophole bunker firing slit concrete embrasure",
     "windows")
def wall_loophole():
    """A stepped horizontal firing slit cast into a thick concrete bunker wall."""
    r = rng(222700)
    c = Canvas("bunker")
    plain_concrete(c, r, 222701)
    c.shade[YY % 16 == 0] -= 0.08
    steps = [rect(10, 20, 44, 18), rect(14, 23, 36, 12), rect(18, 26, 28, 6)]
    for k, m in enumerate(steps):
        c.shade[m] = 0.55 - k * 0.12 + (fbm(8, 2, 222702 + k) - 0.5)[m] * 0.08
        c.shade[m & (YY == m.any(1).nonzero()[0].min())] += 0.08
        c.shade += emboss(~m, 0, 0, cast=0.2) * m
    hole = rect(20, 28, 24, 2)
    c.paint(hole, "void")
    c.shade[hole] = 0.08
    st = rain_streaks(r, 6, 222703, ys=(38,), lmin=6, lmax=18)
    c.shade -= st * 0.2
    for x in (12, 52):
        stamp(c.shade, x - 2, 42, BOLT_HEAD, BOLT_SHADOW)
    grime(c, 222704, 0.5, 0.45)
    return c.render(dither=0.5, grain=0.35, seed=222705)


@tex("wall_win_lattice", "Lattice Window", "wall", "ancient fantasy classic", "window lattice wood screen ancient mud plaster",
     "windows")
def wall_win_lattice():
    """A carved timber lattice screen in a sun-baked mud-plaster wall."""
    r = rng(222800)
    c = Canvas("conc_warm")
    plaster_wall(c, 222801, 0.6, "conc_warm")
    c.shade += relief(fbm(6, 4, 222802), 1.2)
    outer = rect(14, 8, 36, 40)
    lintel = rect(10, 4, 44, 4)
    c.paint(lintel, "beam")
    c.shade[lintel] = (0.55 + (wood_grain(222803, YY, 18, 6.0) - 0.5) * 0.2)[lintel]
    c.shade += emboss(lintel, 0.15, 0.2, 0.3)
    c.paint(outer, "void")
    c.shade[outer] = (0.2 + (fbm(3, 3, 222804) - 0.5) * 0.1)[outer]
    lx, ly = (XX - 14) % 9, (YY - 8) % 9
    lat = outer & ((lx < 2) | (ly < 2) | (np.abs(lx - ly) < 1) | (np.abs(lx + ly - 8) < 1))
    c.paint(lat, "wood_door")
    c.shade[lat] = (0.55 + (fbm(8, 2, 222805) - 0.5) * 0.12)[lat]
    c.shade[lat & ~shift(lat, 1, 0)] += 0.12
    c.shade[shift(lat, 1, 1) & ~lat & outer] -= 0.06
    c.shade += emboss(~outer, 0, 0, cast=0.3, cast_len=2) * outer
    sill(c, 12, 48, 40, 3, "beam", 222806)
    return c.render(dither=0.45, grain=0.25, seed=222807)


@tex("wall_porthole", "Porthole", "wall", "military industrial scifi", "window porthole round brass ship hull sea",
     "windows")
def wall_porthole():
    """A round brass-rimmed porthole bolted through a grey steel hull, the sea outside."""
    r = rng(222900)
    c = Canvas("navy_grey")
    c.shade = 0.5 + (fbm(4, 4, 222901) - 0.5) * 0.12
    c.shade[(YY % 32) == 0] = 0.3
    for x in range(4, S, 8):
        stamp(c.shade, x, 2, RIVET_HEAD, RIVET_SHADOW)
    d = np.hypot(XX + 0.5 - 32, YY + 0.5 - 32)
    glass_m = d < 13
    rim = (d >= 13) & (d < 18)
    c.paint(rim, "brass")
    c.shade[rim] = (0.6 - (YY - 32) / 40 + np.where(d < 15, -0.1, 0.05))[rim]
    c.shade[(d >= 18) & (d < 19.5)] -= 0.15
    for k in range(8):
        t = k * math.pi / 4
        stamp(c.shade, int(32 + math.cos(t) * 15.5) - 1, int(32 + math.sin(t) * 15.5) - 1, DOME_HEAD, DOME_SHADOW)
    sea = glass_m & (YY > 32 + np.sin(XX * 0.5) * 0.8)
    c.paint(glass_m, "day_sky")
    c.shade[glass_m] = (0.65 - (YY - 19) / 26 * 0.2)[glass_m]
    c.paint(sea, "sky_refl")
    c.shade[sea] = (0.35 + ((YY + XX // 3) % 5 == 0) * 0.12)[sea]
    glints(c, glass_m, 14, 0.2)
    c.shade += emboss(~glass_m, 0, 0, cast=0.25) * glass_m
    st = rain_streaks(r, 5, 222902, ys=(50,), lmin=6, lmax=14, wmax=2)
    c.paint((st + (BAYER - 0.5) * 0.3 > 0.55), "rust_stain")
    return c.render(dither=0.45, grain=0.2, seed=222903)


@tex("ceil_skylight", "Glass Skylight", "ceiling", "urban industrial", "ceiling skylight glass sky roof light frame",
     "windows")
def ceil_skylight():
    """Glazed roof lights in a steel grid, sky and clouds overhead, a few leaves on the glass."""
    r = rng(223000)
    c = Canvas("mullion")
    lx, ly = XX % 32, YY % 32
    frame = (lx < 3) | (ly < 3)
    panes = ~frame
    day_view(c, panes, 223001)
    c.shade[panes] += ((ly - 16) / 32 * -0.1)[panes]
    glints(c, panes, 32, 0.15)
    c.paint(frame, "mullion")
    c.shade[frame] = np.where((lx == 0) | (ly == 0), 0.7, np.where((lx == 2) | (ly == 2), 0.3, 0.5))[frame]
    lv = panes & (fbm(16, 2, 223002) + (white(223003) - 0.5) * 0.4 > 0.93) & (ly > 22)
    c.paint(lv, "leaves_dead")
    c.shade[lv] = 0.4
    dirt = panes & (fbm(6, 3, 223004) > 0.62)
    c.shade[dirt] -= 0.08
    return c.render(dither=0.4, grain=0.15, seed=223005)


# ---------------------------------------------------------------------------
# Natural ground surfaces (floors) for biomes, prehistoric and ancient places
# ---------------------------------------------------------------------------

PAL.update({
    "mud":          ramp("1e140c 2e2014 40301e 54402a 685236 786242", 8),
    "mud_wet":      ramp("120c08 1e1610 2c2218 3a2e22", 4),
    "puddle":       ramp("141c22 22303a 344652 4a6070 6a8090 8aa0ae", 7),
    "gravel":       ramp("2a2826 444240 605d58 7c7872 98938a b0aaa0", 8),
    "gravel_warm":  ramp("3a3026 564a3c 726450 8e7e66 a8987c", 6),
    "needles":      ramp("2a1a0c 46301a 62441f 7e5a2a 96703a", 5),
    "leaf_green":   ramp("16240e 22381a 304c22 40622a 547834 688a40", 7),
    "leaf_red":     ramp("3a0e08 5e1a0e 822a14 a03c1c b8542a", 6),
    "leaf_orange":  ramp("4a2208 76380e 9c5216 bc6e22 d48a34", 6),
    "leaf_yellow":  ramp("4a3a0c 6e5814 948024 b49c34 cab450", 6),
    "leaf_brown":   ramp("22160c 3a2614 523820 6a4a2a 7e5c36", 6),
    "ash":          ramp("2a2a2a 3e3e3c 545350 6c6a66 85827c 9a9690", 8),
    "char":         ramp("0e0c0a 181512 221e1a 2e2924", 4),
    "ember":        ramp("3a0a04 7a1a06 c03c0a f07a1c ffc060", 5),
    "basalt":       ramp("0e0e10 18181b 232327 2e2e33 3a3a40 48484e 56565c", 8),
    "seabed":       ramp("2a3a3a 3e5452 566e6a 708a82 8aa49a a0b8ac", 8),
    "seaweed":      ramp("10220e 1a3416 26481e 345e28 447034", 5),
    "coral_pink":   ramp("4a1a22 762a36 a04050 c45c6a dc8088", 6),
    "coral_orange": ramp("4a1e0a 7a3612 a8521c cc7030 e09048", 6),
    "coral_purple": ramp("2a1238 461e5a 643080 8448a0 a46cbc", 6),
    "beach":        ramp("6a5c44 8a7a5c a8987a c2b292 d4c6a6 e0d4b6", 8),
    "shell":        ramp("8a7a6a aa9a88 c8baa6 e0d4c2", 4),
    "alien_soil":   ramp("1a1024 2a1a36 3c2648 503460 664478 7c5690", 8),
    "crystal_cyan": ramp("0a3440 125a6a 1e8496 3ab4c4 7ce0e8 c4f8f8", 6),
    "spore":        ramp("2e4a0a 5a8a12 8ec624 c4f050", 4),
    "jungle_soil":  ramp("140e08 22180e 322416 443220 56422c", 6),
    "root":         ramp("1e140c 302014 46301e 5c4028 70502e 806040", 7),
    "scree":        ramp("262626 3c3c3c 545452 6c6c68 868480 9e9c96", 8),
    "cave_floor":   ramp("161412 221f1c 302c28 3e3934 4e4842 5e5850", 7),
    "clay":         ramp("3a2214 583420 784a2e 98623c b07a4e c08e60", 8),
    "clay_dark":    ramp("1e1008 30190c 442412 563018", 4),
    "wasteland":    ramp("2a2620 403a30 585042 70675a 887e6e 9c9282", 8),
    "toxic_mud":    ramp("1e2014 30341e 444a2a 586036 6c743e", 6),
    "toxic_pool":   ramp("1e3a08 3a6010 5e8a18 88b02a b4d44a dcf07a", 6),
    "tundra":       ramp("2a2a1c 3e3e2a 54523a 6a664a 7e7a5c", 6),
    "hoarfrost":        ramp("6a7888 8a98a6 aab6c2 c6d0d8 dce2e8", 6),
    "permafrost":   ramp("2a2a2e 3c3e44 52565e 6a707a 868e98", 6),
    "dead_grass":   ramp("3a3018 544628 6e5e34 887642 a08e52 b4a264", 8),
    "tar":          ramp("060606 0c0c0c 141414 1e1e1e 2a2a2c 3a3a3e", 6),
    "fern":         ramp("102a10 1a3e18 265620 34702a 468a34 58a040", 7),
    "fossil_bone":  ramp("4a4234 6a604c 8a8066 aaa084 c4bca0", 5),
    "salt":         ramp("7a7a76 9a9a94 b8b8b0 d0d0c8 e2e2dc", 6),
    "flower_white": ramp("8a8a80 b0b0a4 d4d4c8", 3),
    "flower_purple": ramp("3a1a4a 5e2c72 8448a0 a870c0", 4),
    "flower_red":   ramp("5a0e0c 8a1a14 b42a1e d84a32", 4),
    "straw":        ramp("4a3a18 6e5a24 927a32 b09844 c8b05a", 6),
    "eggshell":     ramp("8a8270 aaa290 c8c0ac e0d8c6", 4),
    "farm_soil":    ramp("1e140c 2e2014 42301e 584028 6c5032", 6),
    "savanna":      ramp("4a3414 6a4c1c 8a6a28 a88636 c0a048 d0b45c", 8),
    "red_soil":     ramp("3a160c 5a2412 7a341a 964628", 5),
})


def blades(c, r, n, name, lmin=2, lmax=6, lean=0.5, base=0.42, top=0.45, mask=None, seed=0):
    """Upright grass or reed strokes, lit toward their tips, drawn back to front."""
    cl = fbm(4, 4, seed or 1)
    bl = [(r.uniform(0, S), r.uniform(0, S), int(r.integers(lmin, lmax + 1)), r.uniform(-lean, lean)) for _ in range(n)]
    bl.sort(key=lambda b: b[1])
    m = mat(c, name)
    for bx, by, L, ln in bl:
        if mask is not None and not mask[int(by) % S, int(bx) % S]:
            continue
        lift = cl[int(by) % S, int(bx) % S]
        for k in range(L):
            x, y = int(round(bx + ln * k)) % S, int(round(by - k)) % S
            c.shade[y, x] = base + top * (k + 1) / L * (0.6 + 0.6 * lift)
            c.mat[y, x] = m


def leaves(c, r, n, pals, lmin=2.0, lmax=3.6, aspect=0.5, rib=True, mask=None, tone=0.1):
    """Scatter small lit leaves (ellipses with a midrib and a contact shadow)."""
    allm = np.zeros((S, S), bool)
    for _ in range(n):
        x, y = r.uniform(0, S), r.uniform(0, S)
        if mask is not None and not mask[int(y) % S, int(x) % S]:
            continue
        a, L = r.uniform(0, math.pi), r.uniform(lmin, lmax)
        W = L * aspect
        dx, dy = wrapd(XX + 0.5, x), wrapd(YY + 0.5, y)
        u = dx * math.cos(a) + dy * math.sin(a)
        v = -dx * math.sin(a) + dy * math.cos(a)
        m = (u / L) ** 2 + (v / W) ** 2 < 1
        if not m.any():
            continue
        c.paint(m, pals[int(r.integers(0, len(pals)))])
        c.shade[m] = (0.55 + r.normal(0, tone) - (dx + dy) / (L * 5))[m]
        if rib:
            c.shade[m & (np.abs(v) < 0.5)] -= 0.12
        c.shade[shift(m, 1, 1) & ~m & ~allm] -= 0.15
        allm |= m
    return allm


def twigs(c, r, n, name="wood_gap", lmin=4, lmax=9, shade=0.85):
    for _ in range(n):
        x0, y0 = r.integers(0, S, 2)
        a, L = r.uniform(0, math.pi), r.integers(lmin, lmax)
        ys, xs = line_pts(x0, y0, x0 + math.cos(a) * L, y0 + math.sin(a) * L)
        c.mat[ys, xs] = mat(c, name)
        c.shade[ys, xs] = shade
        c.shade[(ys + 1) % S, (xs + 1) % S] -= 0.12


def rocks(c, nx, ny, seed, name, keep=0.5, base=0.5, k=1.4, jitter=0.9, warp=3.0, sx=1.0, sy=1.0):
    """Angular rocks: voronoi cells kept at random, bevelled and lit; returns mask."""
    cid, d1, d2 = voronoi(nx, ny, seed, jitter=jitter, warp=warp, sx=sx, sy=sy)
    n = int(cid.max()) + 1
    kept = rng(seed + 1).random(n) < keep
    e = d2 - d1
    m = kept[cid] & (e > 1.0)
    h = np.where(m, np.sqrt(np.clip((e - 1.0) / 4.0, 0, 1)) + (fbm(8, 3, seed + 2) - 0.5) * 0.3, -0.2)
    tone = rng(seed + 3).normal(0, 0.07, n)
    c.paint(m, name)
    c.shade[m] = (base + tone[cid] + h * 0.1)[m]
    c.shade += relief(h, k) * m
    c.shade += emboss(m, 0, 0, cast=0.2) * ~m
    return m


def mud_cracks(c, nx, seed, name=None, width=1.2, curl=0.12):
    """Dried-mud polygons: dark cracks between slightly curled plates."""
    cid, d1, d2 = voronoi(nx, nx, seed, jitter=0.9, warp=2.0)
    e = d2 - d1
    cr = e < width
    plate = np.clip(e / 6.0, 0, 1)
    c.shade += np.where(cr, -0.28, relief(-plate, 0.8) + (1 - plate) * curl)
    if name:
        c.paint(cr, name)
    return cr, cid


def puddles(c, seed, coverage, name="puddle", cells=3):
    m = blob_mask(seed, coverage, cells, 4)
    m = keep_big(m, 1)
    c.paint(m, name)
    c.shade[m] = (0.4 + (YY % 64) / 64 * 0.0 + (fbm(4, 2, seed + 1) - 0.5) * 0.15)[m]
    c.shade[m & ~shift(m, 1, 0)] += 0.25
    c.shade[m & ((XX + YY * 2) % 16 < 2)] += 0.15
    c.shade += emboss(~m, 0.0, 0.0, cast=0.15) * m
    return m


@tex("floor_mud", "Mud", "floor", "nature military postapoc", "mud wet brown dirt puddle", "ground")
def floor_mud():
    """Soft wet mud: smeared ridges, boot prints and brown puddles."""
    r = rng(230100)
    c = Canvas("mud")
    h = fbm(4, 5, 230101)
    c.shade = 0.48 + (h - 0.5) * 0.3 + relief(fbm(6, 4, 230102, aspect=(1, 0.6)), 2.5) + (white(230103) - 0.5) * 0.08
    wet = fbm(6, 3, 230104) > 0.6
    c.paint(wet, "mud_wet")
    c.shade[wet] += 0.1
    for fx, fy, a in ((14, 14, 0.2), (22, 30, 0.1), (44, 44, -0.2)):
        fp = Pen().ellipse(fx - 2.5, fy - 4, fx + 2.5, fy + 2).ellipse(fx - 2, fy + 3, fx + 2, fy + 6).mask()
        c.shade[fp] -= 0.16
        c.shade[fp & ~shift(fp, 1, 0)] -= 0.1
        c.shade[shift(fp, -1, 0) & ~fp] += 0.1
    puddles(c, 230105, 0.07, "puddle", 6)
    return c.render(dither=0.55, grain=0.3, seed=230106)


@tex("floor_gravel", "Gravel", "floor", "nature urban industrial", "gravel stone small grey path", "ground")
def floor_gravel():
    """Loose grey gravel: hundreds of small lit stones over darker grit."""
    r = rng(230200)
    c = Canvas("gravel")
    c.shade = 0.35 + (fbm(4, 4, 230201) - 0.5) * 0.15 + (white(230202) - 0.5) * 0.2
    pebbles(c, r, 260, 0.9, 1.9, "gravel")
    pebbles(c, r, 40, 0.8, 1.4, "gravel_warm")
    grime(c, 230203, 0.6, 0.3)
    return c.render(dither=0.5, grain=0.3, seed=230204)


@tex("floor_pebbles", "Pebbles", "floor", "nature", "pebbles stones round river beach", "ground")
def floor_pebbles():
    """Rounded river pebbles of mixed colours, packed close, sand between."""
    r = rng(230300)
    c = Canvas("sand")
    c.shade = 0.4 + (white(230301) - 0.5) * 0.2
    pebbles(c, r, 110, 2.4, 4.2, "pebble")
    pebbles(c, r, 40, 2.0, 3.6, "gravel_warm")
    pebbles(c, r, 30, 1.8, 3.2, "slate")
    c.shade += (fbm(16, 2, 230302) - 0.5) * 0.06
    return c.render(dither=0.5, grain=0.25, seed=230303)


@tex("floor_rock", "Bare Rock", "floor", "nature prehistoric", "rock stone bedrock grey ground crack lichen", "ground")
def floor_rock():
    """Fractured bedrock: broad weathered slabs, deep joints, lichen spots."""
    r = rng(230400)
    c = Canvas("scree")
    cid, d1, d2 = voronoi(3, 3, 230401, jitter=0.9, warp=8.0)
    e = d2 - d1
    joint = e < 1.3
    h = np.clip(e / 10, 0, 1) + (fbm(6, 4, 230402) - 0.5) * 0.4
    tone = r.normal(0, 0.06, int(cid.max()) + 1)
    c.shade = 0.52 + tone[cid] + relief(h, 2.0) + (fbm(16, 2, 230403) - 0.5) * 0.1
    c.shade[joint] = 0.15
    c.paint(joint, "rock_dark")
    lich = (fbm(10, 3, 230404) + (white(230405) - 0.5) * 0.3 > 0.78) & ~joint
    c.paint(lich, "lichen")
    pebbles(c, r, 10, 0.8, 1.6, "gravel")
    return c.render(dither=0.5, grain=0.35, seed=230406)


@tex("floor_moss", "Moss", "floor", "nature fantasy prehistoric", "moss green ground soft stones forest", "ground")
def floor_moss():
    """Deep cushions of moss over buried stones, a few dark hollows."""
    r = rng(230500)
    c = Canvas("moss_bright")
    cush = fbm(5, 4, 230501)
    c.shade = 0.4 + (cush - 0.5) * 0.4 + relief(cush, 3.0) + (white(230502) - 0.5) * 0.2
    tuft = white(230503) < 0.2
    c.shade[tuft] += 0.12
    hol = cush < 0.25
    c.paint(hol, "moss")
    c.shade[hol] -= 0.1
    st = rocks(c, 8, 8, 230504, "stone", keep=0.12, base=0.42)
    over = st & (fbm(8, 3, 230505) > 0.45)
    c.paint(over, "moss_bright")
    return c.render(dither=0.45, grain=0.3, seed=230506)


@tex("floor_forest", "Forest Floor", "floor", "nature hunting fantasy horror", "forest leaves needles twigs soil ground", "ground")
def floor_forest():
    """Dark forest soil under needles, fallen leaves and twigs."""
    r = rng(230600)
    c = Canvas("jungle_soil")
    c.shade = 0.4 + (fbm(4, 4, 230601) - 0.5) * 0.25 + (white(230602) - 0.5) * 0.15
    for _ in range(220):
        x0, y0 = r.uniform(0, S, 2)
        a = r.uniform(0, math.pi)
        ys, xs = line_pts(x0, y0, x0 + math.cos(a) * 3, y0 + math.sin(a) * 3)
        c.mat[ys, xs] = mat(c, "needles")
        c.shade[ys, xs] = r.uniform(0.4, 0.8)
    leaves(c, r, 40, ("leaf_brown", "leaf_brown", "leaf_orange", "leaf_yellow"), 2.0, 3.2)
    twigs(c, r, 6, "root", 5, 11, 0.7)
    grime(c, 230603, 0.55, 0.3)
    return c.render(dither=0.45, grain=0.25, seed=230604)


@tex("floor_swamp", "Swamp Ground", "floor", "nature horror prehistoric", "swamp marsh bog mud water reeds algae", "ground")
def floor_swamp():
    """Boggy ground: black mud, pools skinned with green algae, reed stubble."""
    r = rng(230700)
    c = Canvas("mud_wet")
    c.shade = 0.5 + (fbm(4, 4, 230701) - 0.5) * 0.3 + relief(fbm(6, 3, 230702), 2.0)
    pool = keep_big(blob_mask(230703, 0.3, 6, 3), 1)
    c.paint(pool, "slime")
    c.shade[pool] = (0.3 + (fbm(5, 3, 230704) - 0.5) * 0.15)[pool]
    scum = pool & (fbm(10, 3, 230705) + (white(230706) - 0.5) * 0.2 > 0.58)
    c.paint(scum, "slime_scum")
    c.shade[scum] = (0.5 + white(230707) * 0.3)[scum]
    c.shade[pool & ~shift(pool, 1, 0)] += 0.15
    blades(c, r, 90, "grass_dry", 2, 5, 0.3, 0.3, 0.45, mask=~pool, seed=230708)
    return c.render(dither=0.45, grain=0.25, seed=230709)


@tex("floor_ash", "Ash", "floor", "nature postapoc horror", "ash grey burnt fire volcanic dust ember", "ground")
def floor_ash():
    """Soft grey ash drifted over charred lumps, a few embers still glowing."""
    r = rng(230800)
    c = Canvas("ash")
    h = fbm(3, 5, 230801)
    c.shade = 0.55 + (h - 0.5) * 0.25 + relief(h, 2.5) + (white(230802) - 0.5) * 0.12
    lumps = rocks(c, 10, 10, 230803, "char", keep=0.14, base=0.5, k=1.0)
    emb = lumps & (white(230804) < 0.06)
    c.paint(emb, "ember")
    c.shade[emb] = 0.6 + white(230805)[emb] * 0.4
    grime(c, 230806, 0.6, 0.3)
    return c.render(dither=0.45, grain=0.3, seed=230807)


@tex("floor_basalt", "Volcanic Rock", "floor", "nature prehistoric fantasy", "basalt volcanic rock black lava cooled", "ground")
def floor_basalt():
    """Cooled black lava: ropy folds, gas holes and sharp cracks."""
    r = rng(230900)
    c = Canvas("basalt")
    rope = np.sin(2 * np.pi * (XX + 2 * YY) / 16 + 6 * fbm(3, 4, 230901))
    h = rope * 0.3 + fbm(4, 4, 230902)
    c.shade = 0.58 + relief(h, 2.6) + (h - 0.5) * 0.15 + (fbm(16, 2, 230903) - 0.5) * 0.14
    ves = (white(230904) < 0.05)
    c.shade[ves] = 0.1
    c.shade[shift(ves, 1, 1) & ~ves] += 0.1
    for x, y, a in ((10, 10, 0.6), (40, 36, 2.4)):
        draw_crack(c, crack(r, x, y, 30, a, 0.4, 0.08), 0.35, 0.08)
    return c.render(dither=0.45, grain=0.3, seed=230905)


@tex("floor_seabed", "Seabed", "floor", "nature", "seabed sand underwater sea ocean ripples shells weed", "ground")
def floor_seabed():
    """Rippled sea sand in blue-green light, shells and strands of weed."""
    r = rng(231000)
    c = Canvas("seabed")
    ph = 2 * np.pi * (XX + 4 * YY) / 32 + 2.5 * fbm(2, 4, 231001)
    h = np.sin(ph)
    c.shade = 0.52 + relief(h, 0.35) + (fbm(3, 4, 231002) - 0.5) * 0.2 + (white(231003) - 0.5) * 0.08
    caust = (fbm(8, 3, 231004) > 0.66) & (white(231005) < 0.5)
    c.shade[caust] += 0.1
    pebbles(c, r, 8, 1.0, 1.8, "shell")
    for _ in range(5):
        x, y = r.uniform(0, S, 2)
        pts = [(x + math.sin(k * 0.8) * 1.5, y - k) for k in range(10)]
        wm = Pen().line(pts, width=2).mask()
        c.paint(wm, "seaweed")
        c.shade[wm] = (0.4 + (YY % 3) * 0.1)[wm]
    return c.render(dither=0.45, grain=0.25, seed=231006)


@tex("floor_coral", "Coral Bed", "floor", "nature", "coral reef underwater pink orange purple sea", "ground")
def floor_coral():
    """A reef floor packed with brain, branch and plate corals in warm colours."""
    r = rng(231100)
    c = Canvas("seabed")
    c.shade = 0.4 + (fbm(4, 4, 231101) - 0.5) * 0.2 + (white(231102) - 0.5) * 0.1
    cid, d1, d2 = voronoi(6, 6, 231103, jitter=0.9, warp=4.0)
    n = int(cid.max()) + 1
    kind = r.integers(0, 4, n)
    pal = ("coral_pink", "coral_orange", "coral_purple", "seaweed")
    e = d2 - d1
    body = (e > 1.0) & (r.random(n) < 0.8)[cid]
    for k, name in enumerate(pal):
        c.paint(body & (kind[cid] == k), name)
    brain = np.sin((d1 * 2.2) + fbm(6, 3, 231104) * 6)
    h = np.sqrt(np.clip((e - 1.5) / 6, 0, 1))
    maze = np.abs(np.sin(fbm(8, 3, 231107) * 34)) < 0.35
    polyp = (XX % 4 == 0) & (YY % 4 == (XX // 4) % 4)
    rings = np.abs(np.sin(d1 * 1.3)) < 0.35
    k = kind[cid]
    c.shade[body] = (0.5 + h * 0.12 - maze * 0.28 * (k == 0) - polyp * 0.3 * (k == 1) - rings * 0.22 * (k == 2)
                     + (white(231106) - 0.5) * 0.3 * (k == 3))[body]
    c.shade += relief(h, 1.6) * body
    c.shade += emboss(body, 0, 0, cast=0.2) * ~body
    return c.render(dither=0.45, grain=0.25, seed=231106)


@tex("floor_beach", "Beach Sand", "floor", "nature", "beach sand pale shells wet seaweed coast", "ground")
def floor_beach():
    """Pale beach sand, damp darker patches, broken shells and a strand of weed."""
    r = rng(231200)
    c = Canvas("beach")
    c.shade = 0.62 + (fbm(3, 4, 231201) - 0.5) * 0.14 + (white(231202) - 0.5) * 0.12
    wet = fbm(6, 3, 231203) > 0.64
    c.shade[wet] -= 0.1
    c.shade[tide_ring(wet)] -= 0.06
    for fx, fy in ((12, 40), (20, 30), (28, 20)):
        fp = Pen().ellipse(fx - 2, fy - 3, fx + 2, fy + 2).mask()
        c.shade[fp] -= 0.1
        c.shade[shift(fp, -1, 0) & ~fp] += 0.06
    pebbles(c, r, 12, 0.8, 1.6, "shell")
    wm = Pen().line([(40, 50), (46, 48), (52, 51), (58, 49)], width=2).mask()
    c.paint(wm, "seaweed")
    c.shade[wm] = 0.45
    return c.render(dither=0.45, grain=0.25, seed=231204)


@tex("floor_alien_soil", "Alien Soil", "floor", "scifi", "alien soil purple crystal glow spores planet", "ground")
def floor_alien_soil():
    """Violet alien soil, cyan crystal shards breaking through, glowing spore cups."""
    r = rng(231300)
    c = Canvas("alien_soil")
    h = fbm(4, 5, 231301)
    c.shade = 0.48 + (h - 0.5) * 0.3 + relief(h, 2.5) + (white(231302) - 0.5) * 0.12
    for _ in range(7):
        x, y = r.uniform(0, S, 2)
        a = r.uniform(0, 6.28)
        L = r.uniform(3, 6)
        cr = Pen().poly([(x, y), (x + math.cos(a) * L - math.sin(a) * 1.5, y + math.sin(a) * L + math.cos(a) * 1.5),
                         (x + math.cos(a) * L * 1.3, y + math.sin(a) * L * 1.3),
                         (x + math.cos(a) * L + math.sin(a) * 1.5, y + math.sin(a) * L - math.cos(a) * 1.5)]).mask()
        c.paint(cr, "crystal_cyan")
        c.shade[cr] = (0.5 + ((XX + YY) % 3 == 0) * 0.3)[cr]
        c.shade[shift(cr, 1, 1) & ~cr] -= 0.15
    sp = white(231303) < 0.012
    sp = dilate(sp) & (white(231304) < 0.7)
    c.paint(sp, "spore")
    c.shade[sp] = 0.85
    return c.render(dither=0.45, grain=0.25, seed=231305)


@tex("floor_jungle", "Jungle Ground", "floor", "nature prehistoric", "jungle ground leaves broad roots soil wet", "ground")
def floor_jungle():
    """Black wet jungle soil under broad fallen leaves and creeping roots."""
    r = rng(231400)
    c = Canvas("jungle_soil")
    c.shade = 0.38 + (fbm(4, 4, 231401) - 0.5) * 0.2 + (white(231402) - 0.5) * 0.12
    rt = np.zeros((S, S), bool)
    for x, y, a in ((0, 20, 0.2), (30, 60, -0.9), (50, 10, 2.2)):
        pts = []
        for k in range(14):
            a += r.normal(0, 0.25)
            x, y = x + math.cos(a) * 4, y + math.sin(a) * 4
            pts.append((x, y))
        rt |= Pen().line(pts, width=3).mask()
    c.paint(rt, "root")
    c.shade[rt] = (0.5 + (fbm(8, 2, 231403) - 0.5) * 0.2)[rt]
    c.shade += emboss(rt, 0.15, 0.15, 0.2)
    leaves(c, r, 26, ("leaf_green", "leaf_green", "leaf_brown"), 3.5, 6.0, 0.45)
    return c.render(dither=0.45, grain=0.25, seed=231404)


@tex("floor_scree", "Mountain Scree", "floor", "nature", "scree rock mountain stones angular grey", "ground")
def floor_scree():
    """Angular broken rock fragments of a mountain slope."""
    r = rng(231500)
    c = Canvas("scree")
    c.shade = 0.3 + (white(231501) - 0.5) * 0.15
    rocks(c, 8, 8, 231502, "scree", keep=0.85, base=0.52, k=1.6, jitter=0.95, warp=2.0)
    rocks(c, 4, 4, 231503, "stone", keep=0.3, base=0.5, k=1.6)
    return c.render(dither=0.45, grain=0.3, seed=231504)


@tex("floor_cave", "Cave Floor", "floor", "nature fantasy prehistoric horror", "cave floor gravel damp rock dark", "ground")
def floor_cave():
    """Damp dark cave floor: grit, fallen stones, a glistening puddle."""
    r = rng(231600)
    c = Canvas("cave_floor")
    h = fbm(3, 5, 231601)
    c.shade = 0.45 + (h - 0.5) * 0.3 + relief(h, 2.5) + (white(231602) - 0.5) * 0.18
    rocks(c, 8, 8, 231603, "rock", keep=0.2, base=0.5, k=1.5)
    pebbles(c, r, 40, 0.8, 1.5, "cave_floor")
    puddles(c, 231604, 0.05, "puddle", 6)
    return c.render(dither=0.5, grain=0.35, seed=231605)


@tex("floor_desert_cracked", "Cracked Earth", "floor", "nature ancient postapoc", "earth cracked dry mud desert drought", "ground")
def floor_desert_cracked():
    """Sun-baked mud split into curling polygons."""
    r = rng(231700)
    c = Canvas("clay")
    c.shade = 0.55 + (fbm(3, 4, 231701) - 0.5) * 0.15 + (white(231702) - 0.5) * 0.08
    cr, cid = mud_cracks(c, 6, 231703, "clay_dark")
    return c.render(dither=0.45, grain=0.25, seed=231704)


@tex("floor_desert", "Desert Ground", "floor", "nature ancient military", "desert ground gravel hardpan stones dry sand", "ground")
def floor_desert():
    """Wind-scoured desert pavement: packed pale sand strewn with small sun-darkened pebbles."""
    r = rng(231800)
    c = Canvas("sand", 0.5)
    c.shade = 0.56 + (fbm(2, 4, 231801) - 0.5) * 0.16 + (fbm(16, 2, 231803) - 0.5) * 0.06 + (white(231802) - 0.5) * 0.08
    pebbles(c, r, 150, 0.5, 1.1, "gravel_warm")
    pebbles(c, r, 45, 0.5, 1.0, "rock")
    pebbles(c, r, 8, 1.4, 2.2, "gravel_warm")
    return c.render(dither=0.45, grain=0.25, seed=231804)


@tex("floor_wasteland", "Rocky Wasteland", "floor", "postapoc nature military", "wasteland rocks dust dead barren", "ground")
def floor_wasteland():
    """Dusty grey-brown waste: rocks, dead stalks, a rusted scrap of metal."""
    r = rng(231900)
    c = Canvas("wasteland")
    h = fbm(4, 5, 231901)
    c.shade = 0.5 + (h - 0.5) * 0.25 + relief(h, 2.0) + (white(231902) - 0.5) * 0.12
    rocks(c, 6, 6, 231903, "scree", keep=0.25, base=0.5)
    blades(c, r, 40, "dead_grass", 2, 4, 0.6, 0.35, 0.4, seed=231904)
    sc = Pen().poly([(40, 40), (47, 38), (49, 43), (42, 45)]).mask()
    c.paint(sc, "rust")
    c.shade[sc] = 0.5
    c.shade += emboss(sc, 0.15, 0.15, 0.25)
    return c.render(dither=0.5, grain=0.3, seed=231905)


@tex("floor_toxic", "Toxic Ground", "floor", "postapoc scifi horror", "toxic ground waste green puddle cracked poison", "ground")
def floor_toxic():
    """Dead cracked soil with luminous green chemical pools."""
    r = rng(232000)
    c = Canvas("toxic_mud")
    c.shade = 0.5 + (fbm(3, 4, 232001) - 0.5) * 0.2
    mud_cracks(c, 5, 232002, "clay_dark", 1.0, 0.06)
    pool = keep_big(blob_mask(232003, 0.14, 6, 3), 1)
    c.paint(pool, "toxic_pool")
    c.shade[pool] = (0.45 + (fbm(6, 3, 232004) - 0.5) * 0.3)[pool]
    ring = dilate(pool) & ~pool
    c.paint(ring, "acid_foam")
    c.shade[ring] = 0.4
    c.shade[pool & (white(232005) < 0.02)] = 1.0
    return c.render(dither=0.45, grain=0.25, seed=232006)


@tex("floor_tundra", "Tundra", "floor", "nature prehistoric", "tundra moss lichen snow cold low plants", "ground")
def floor_tundra():
    """Low tundra mat: lichen, moss and dwarf shrubs with patches of old snow."""
    r = rng(232100)
    c = Canvas("tundra")
    h = fbm(4, 4, 232101)
    c.shade = 0.48 + (h - 0.5) * 0.3 + relief(h, 2.0) + (white(232102) - 0.5) * 0.2
    lich = fbm(8, 3, 232103) > 0.6
    c.paint(lich, "lichen")
    red = (fbm(10, 3, 232104) > 0.72) & ~lich
    c.paint(red, "leaf_red")
    snow = keep_big(blob_mask(232105, 0.14, 6, 3), 1)
    c.paint(snow, "snow")
    c.shade[snow] = (0.7 + relief(fbm(6, 3, 232106), 2.0))[snow]
    c.shade[tide_ring(snow)] -= 0.1
    return c.render(dither=0.45, grain=0.3, seed=232107)


@tex("floor_permafrost", "Permafrost", "floor", "nature prehistoric", "permafrost frozen soil ice polygons cold", "ground")
def floor_permafrost():
    """Frozen ground heaved into polygons, ice filling the cracks."""
    r = rng(232200)
    c = Canvas("permafrost")
    c.shade = 0.5 + (fbm(3, 4, 232201) - 0.5) * 0.2 + (white(232202) - 0.5) * 0.12
    cr, cid = mud_cracks(c, 4, 232203, None, 1.4, 0.15)
    c.paint(cr, "ice")
    c.shade[cr] = (0.35 + (white(232204) - 0.5) * 0.2)[cr]
    fr = (fbm(12, 2, 232205) + (white(232206) - 0.5) * 0.3 > 0.8) & ~cr
    c.paint(fr, "hoarfrost")
    c.shade[fr] = 0.7
    pebbles(c, r, 14, 0.8, 1.6, "gravel")
    return c.render(dither=0.45, grain=0.3, seed=232207)


@tex("floor_frost", "Frozen Ground", "floor", "nature horror", "frozen frost ground hoarfrost grass cold winter", "ground")
def floor_frost():
    """Frozen grass and soil furred with white hoarfrost."""
    r = rng(232300)
    c = Canvas("tundra")
    c.shade = 0.35 + (fbm(4, 4, 232301) - 0.5) * 0.2
    blades(c, r, 420, "dead_grass", 2, 4, 0.6, 0.3, 0.35, seed=232302)
    fr = (white(232303) < 0.3) & (fbm(6, 3, 232304) > 0.4)
    c.paint(fr, "hoarfrost")
    c.shade[fr] = (0.55 + white(232305) * 0.4)[fr]
    return c.render(dither=0.4, grain=0.25, seed=232306)


@tex("floor_grass_dead", "Dead Grass", "floor", "nature postapoc horror military", "grass dead dry yellow brown straw", "ground")
def floor_grass_dead():
    """Flattened dry grass, straw-yellow and grey, bare earth showing through."""
    r = rng(232400)
    c = Canvas("earth")
    c.shade = 0.35 + (fbm(4, 4, 232401) - 0.5) * 0.2 + (white(232402) - 0.5) * 0.12
    blades(c, r, 480, "dead_grass", 2, 6, 1.2, 0.35, 0.45, seed=232403)
    grime(c, 232404, 0.6, 0.25)
    return c.render(dither=0.4, grain=0.2, seed=232405)


@tex("floor_leaves_wet", "Wet Leaves", "floor", "nature horror", "leaves wet fallen dark brown autumn rain", "ground")
def floor_leaves_wet():
    """A dark sodden mat of fallen leaves, glistening, with a little standing water."""
    r = rng(232500)
    c = Canvas("mud_wet")
    c.shade = 0.4 + (fbm(4, 4, 232501) - 0.5) * 0.2
    leaves(c, r, 130, ("leaf_brown", "leaf_brown", "leaf_green", "leaf_orange"), 2.5, 4.0, 0.5, tone=0.08)
    c.shade -= 0.1
    gl = white(232502) < 0.03
    c.shade[gl] += 0.3
    return c.render(dither=0.45, grain=0.2, seed=232504)


@tex("floor_leaves_autumn", "Autumn Leaves", "floor", "nature hunting horror", "leaves autumn red orange yellow fallen grass", "ground")
def floor_leaves_autumn():
    """Bright red, orange and yellow leaves drifted over the grass."""
    r = rng(232600)
    c = Canvas("grass")
    c.shade = 0.3 + (fbm(4, 4, 232601) - 0.5) * 0.15
    blades(c, r, 200, "grass", 2, 4, 0.5, 0.35, 0.35, seed=232602)
    leaves(c, r, 110, ("leaf_red", "leaf_orange", "leaf_yellow", "leaf_orange", "leaf_brown"), 2.2, 3.6)
    return c.render(dither=0.4, grain=0.2, seed=232603)


@tex("floor_roots", "Forest Roots", "floor", "nature fantasy horror", "roots forest tree gnarled soil moss", "ground")
def floor_roots():
    """Thick gnarled tree roots snaking over mossy soil."""
    r = rng(232700)
    c = Canvas("jungle_soil")
    c.shade = 0.4 + (fbm(4, 4, 232701) - 0.5) * 0.2 + (white(232702) - 0.5) * 0.15
    moss = fbm(5, 4, 232703) > 0.55
    c.paint(moss, "moss")
    rt = np.zeros((S, S), bool)
    for k, (x, y, a, w) in enumerate(((-4, 8, 0.3, 6), (-4, 44, -0.2, 5), (20, -4, 1.4, 4), (46, -4, 1.8, 4))):
        pts = []
        for i in range(20):
            a += r.normal(0, 0.18)
            x, y = x + math.cos(a) * 4, y + math.sin(a) * 4
            pts.append((x, y))
        m = Pen().line(pts, width=w).mask()
        rt |= m
    c.paint(rt, "root")
    g = wood_grain(232704, XX + YY, 30, 6.0)
    c.shade[rt] = (0.5 + (g - 0.5) * 0.15)[rt]
    core = erode(rt)
    c.shade[rt & ~core & ~shift(rt, 1, 0)] += 0.15
    c.shade[rt & ~core & ~shift(rt, -1, 0)] -= 0.15
    c.shade += emboss(rt, 0, 0, cast=0.3, cast_len=2) * ~rt
    mr = rt & (fbm(8, 3, 232705) > 0.68)
    c.paint(mr, "moss")
    return c.render(dither=0.45, grain=0.25, seed=232706)


@tex("floor_salt", "Salt Flat", "floor", "nature", "salt flat white crust polygons dry lake", "ground")
def floor_salt():
    """Blinding white salt crust pushed up into ridged polygons."""
    r = rng(232800)
    c = Canvas("salt")
    c.shade = 0.62 + (fbm(3, 4, 232801) - 0.5) * 0.12 + (white(232802) - 0.5) * 0.06
    cid, d1, d2 = voronoi(4, 4, 232803, jitter=0.8, warp=2.0)
    e = d2 - d1
    ridge = e < 1.6
    c.shade[ridge] += 0.15
    c.shade[shift(ridge, 1, 1) & ~ridge] -= 0.12
    return c.render(dither=0.4, grain=0.25, seed=232804)


@tex("floor_badlands", "Badlands Clay", "floor", "nature prehistoric", "badlands clay red eroded rills dry", "ground")
def floor_badlands():
    """Red-banded clay cut by little runnels where the rain drains off."""
    r = rng(232900)
    c = Canvas("clay")
    band = np.sin(2 * np.pi * (YY + 6 * fbm(2, 3, 232901)) / 16)
    c.shade = 0.52 + band * 0.08 + (fbm(4, 4, 232902) - 0.5) * 0.15
    pale = band > 0.6
    c.paint(pale, "sandstone")
    rills = np.zeros((S, S))
    for _ in range(9):
        streak(rills, r, r.integers(0, S), r.integers(0, S), r.integers(10, 30), width=1, strength=1.0, wander=0.35)
    rl = rills > 0.2
    c.shade[rl] -= 0.22
    c.shade[shift(rl, 0, 1) & ~rl] += 0.1
    return c.render(dither=0.45, grain=0.25, seed=232903)


@tex("floor_meadow", "Flower Meadow", "floor", "nature fantasy", "meadow grass flowers alpine spring", "ground")
def floor_meadow():
    """Lush meadow grass dotted with white, purple and red flowers."""
    r = rng(233000)
    c = Canvas("grass")
    c.shade = 0.25 + (fbm(4, 4, 233001) - 0.5) * 0.2
    blades(c, r, 520, "grass", 2, 5, 0.5, 0.45, 0.45, seed=233002)
    for name, n in (("flower_white", 18), ("flower_purple", 14), ("btn_yellow", 10), ("flower_red", 6)):
        for _ in range(n):
            x, y = int(r.integers(0, S)), int(r.integers(0, S))
            for dx, dy, v in ((0, 0, 0.95), (1, 0, 0.7), (0, 1, 0.6), (-1, 0, 0.7), (0, -1, 0.8)):
                c.mat[(y + dy) % S, (x + dx) % S] = mat(c, name)
                c.shade[(y + dy) % S, (x + dx) % S] = v
    return c.render(dither=0.4, grain=0.2, seed=233003)


@tex("floor_savanna", "Savanna Grass", "floor", "nature prehistoric hunting", "savanna grass dry golden tall red soil", "ground")
def floor_savanna():
    """Tall golden grass tufts over red earth."""
    r = rng(233100)
    c = Canvas("red_soil")
    c.shade = 0.45 + (fbm(4, 4, 233101) - 0.5) * 0.2 + (white(233102) - 0.5) * 0.15
    tuft = fbm(10, 2, 233103) > 0.35
    blades(c, r, 420, "savanna", 3, 7, 0.7, 0.35, 0.5, mask=tuft, seed=233104)
    return c.render(dither=0.4, grain=0.2, seed=233105)


@tex("floor_tar", "Tar Pit", "floor", "prehistoric nature horror", "tar pit black sticky bubbles oil asphalt", "ground")
def floor_tar():
    """Black glossy tar with slow bubbles and a sheen of rainbow-dark oil."""
    r = rng(233200)
    c = Canvas("tar")
    h = fbm(3, 4, 233201)
    c.shade = 0.5 + relief(h, 4.0) + (h - 0.5) * 0.2
    sheen = (fbm(6, 3, 233202) > 0.6) & (white(233203) < 0.7)
    c.shade[sheen] += 0.25
    c.shade[np.abs(np.sin(2 * np.pi * (XX + 2 * YY) / 32 + fbm(3, 3, 233207) * 8)) < 0.08] += 0.15
    for _ in range(9):
        bx, by, br = r.uniform(0, S), r.uniform(0, S), r.uniform(1.2, 3.0)
        d = np.hypot(wrapd(XX + 0.5, bx), wrapd(YY + 0.5, by))
        b = d < br
        c.shade[b] = (0.6 + (1 - d / br) * 0.25)[b]
        c.shade[(d < br + 0.8) & ~b] = 0.1
        c.shade[(np.abs(wrapd(XX + 0.5, bx - br * 0.4)) < 0.6) & (np.abs(wrapd(YY + 0.5, by - br * 0.4)) < 0.6)] = 1.0
    edge = keep_big(blob_mask(233204, 0.06, 8, 3), 1)
    c.paint(edge, "mud")
    c.shade[edge] = (0.4 + (white(233205) - 0.5) * 0.2)[edge]
    pebbles(c, r, 6, 1.0, 1.8, "fossil_bone")
    return c.render(dither=0.4, grain=0.2, seed=233206)


@tex("floor_ferns", "Fern Floor", "floor", "prehistoric nature fantasy", "ferns fronds green prehistoric jungle forest", "ground")
def floor_ferns():
    """A carpet of fern fronds seen from above, dark soil between them."""
    r = rng(233300)
    c = Canvas("jungle_soil")
    c.shade = 0.35 + (fbm(4, 4, 233301) - 0.5) * 0.2
    m = mat(c, "fern")
    fronds = [(r.uniform(0, S), r.uniform(0, S), r.uniform(0, 6.28), r.uniform(7, 12)) for _ in range(28)]
    for x, y, a, L in fronds:
        for k in range(int(L)):
            t = k / L
            px, py = x + math.cos(a) * k, y + math.sin(a) * k
            c.mat[int(py) % S, int(px) % S] = m
            c.shade[int(py) % S, int(px) % S] = 0.35 + t * 0.2
            w = (1 - t) * 3.5 + 0.5
            if k % 2:
                continue
            for sgn in (-1, 1):
                for j in range(1, int(w) + 1):
                    qx = px + math.cos(a + sgn * 1.1) * j
                    qy = py + math.sin(a + sgn * 1.1) * j
                    c.mat[int(qy) % S, int(qx) % S] = m
                    c.shade[int(qy) % S, int(qx) % S] = 0.45 + t * 0.3 + (j == int(w)) * 0.1 - (k % 2) * 0.08
        a += 0
    return c.render(dither=0.4, grain=0.2, seed=233302)


@tex("floor_fossil", "Fossil Bed", "floor", "prehistoric nature", "fossil bed rock ammonite bones shell ancient", "ground")
def floor_fossil():
    """Grey shale packed with spiral shells and the odd bone, weathering out."""
    r = rng(233400)
    c = Canvas("stone")
    c.shade = 0.5 + (fbm(4, 4, 233401) - 0.5) * 0.2 + relief(fbm(8, 3, 233402, aspect=(1, 0.3)), 1.5)
    c.shade[(YY % 16) == 0] -= 0.1
    for k in range(5):
        fx, fy, rad = r.uniform(0, S), r.uniform(0, S), r.uniform(5.0, 8.0)
        d = np.hypot(wrapd(XX + 0.5, fx), wrapd(YY + 0.5, fy))
        a = np.arctan2(wrapd(YY + 0.5, fy), wrapd(XX + 0.5, fx))
        sp = (d < rad)
        groove = sp & (np.abs(np.sin(np.log(d + 1.0) * 2.6 * math.pi / 2 - a / 2)) < 0.22)
        rib = sp & (np.sin(a * 16 + d * 0.6) > 0.5) & ~groove & (d > 2)
        c.paint(sp, "fossil_bone")
        c.shade[sp] = (0.5 + (1 - d / rad) * 0.15)[sp]
        c.shade[groove] -= 0.3
        c.shade[rib] += 0.1
        c.shade += emboss(sp, 0.12, 0.12, 0.2)
    bone = Pen().line([(10, 50), (24, 46)], width=3).ellipse(7, 47, 12, 53).ellipse(22, 43, 27, 49).mask()
    c.paint(bone, "fossil_bone")
    c.shade[bone] = 0.6
    c.shade += emboss(bone, 0.15, 0.15, 0.2)
    return c.render(dither=0.45, grain=0.3, seed=233403)


@tex("floor_nest", "Nest Ground", "floor", "prehistoric nature", "nest straw twigs eggshell dinosaur trampled", "ground")
def floor_nest():
    """Trampled earth strewn with nesting straw, twigs and broken eggshell."""
    r = rng(233500)
    c = Canvas("earth")
    c.shade = 0.45 + (fbm(4, 4, 233501) - 0.5) * 0.2 + (white(233502) - 0.5) * 0.12
    for _ in range(170):
        x0, y0 = r.uniform(0, S, 2)
        a = r.uniform(0, math.pi)
        L = r.uniform(3, 7)
        ys, xs = line_pts(x0, y0, x0 + math.cos(a) * L, y0 + math.sin(a) * L)
        c.mat[ys, xs] = mat(c, "straw")
        c.shade[ys, xs] = r.uniform(0.4, 0.85)
    twigs(c, r, 10, "root", 5, 10, 0.6)
    for _ in range(6):
        x, y = r.uniform(0, S, 2)
        sh = ragged(r, x, y, 2.2, 1.6, 8, 0.5)
        c.paint(sh, "eggshell")
        c.shade[sh] = 0.65
        c.shade[shift(sh, 1, 1) & ~sh] -= 0.15
    return c.render(dither=0.45, grain=0.25, seed=233503)


@tex("floor_farmland", "Ploughed Field", "floor", "ancient medieval nature", "farm field soil furrows plough crops sprouts", "ground")
def floor_farmland():
    """Ploughed furrows of dark soil with a row of green sprouts on each ridge."""
    r = rng(233600)
    c = Canvas("farm_soil")
    f = np.sin(2 * np.pi * YY / 8 + fbm(2, 3, 233601) * 1.5)
    c.shade = 0.5 + f * 0.15 + relief(f, 1.2) + (white(233602) - 0.5) * 0.15
    clods = fbm(12, 2, 233603) > 0.7
    c.shade += emboss(clods, 0.1, 0.1, 0.1)
    sp = (np.abs(((YY + 2) % 8) - 4) < 0.5) & (XX % 4 == 1) & (white(233604) < 0.8)
    c.paint(sp | shift(sp, -1, 0), "leaf_green")
    c.shade[sp] = 0.55
    c.shade[shift(sp, -1, 0)] = 0.8
    return c.render(dither=0.45, grain=0.25, seed=233605)


@tex("floor_riverbed", "Riverbed Stones", "floor", "nature prehistoric ancient", "riverbed stones algae wet river pebbles", "ground")
def floor_riverbed():
    """Smooth river stones slick with green-brown algae, sand in the hollows."""
    r = rng(233700)
    c = Canvas("seabed")
    c.shade = 0.38 + (white(233701) - 0.5) * 0.2
    st = pebbles(c, r, 55, 2.4, 4.6, "pebble")
    pebbles(c, r, 18, 2.0, 3.6, "slate")
    alg = (fbm(5, 3, 233702) + (white(233703) - 0.5) * 0.2 > 0.5) & (c.mat != 0)
    c.paint(alg, "moss")
    c.shade[alg] -= 0.06
    gl = (c.mat != 0) & (white(233704) < 0.03)
    c.shade[gl] += 0.3
    return c.render(dither=0.45, grain=0.25, seed=233705)


@tex("floor_burnt", "Burned Earth", "floor", "postapoc military horror nature", "burnt earth charred black scorched fire ash", "ground")
def floor_burnt():
    """Scorched ground: black char, grey ash, burnt stubble and cinders."""
    r = rng(233800)
    c = Canvas("earth")
    c.shade = 0.4 + (fbm(4, 4, 233801) - 0.5) * 0.2 + (white(233802) - 0.5) * 0.12
    ch = fbm(6, 3, 233803) > 0.45
    c.paint(ch, "char")
    c.shade[ch] = (0.45 + (white(233804) - 0.5) * 0.3)[ch]
    ash = (fbm(8, 3, 233805) > 0.6) & ~ch
    c.paint(ash, "ash")
    c.shade[ash] = 0.55
    blades(c, r, 120, "char", 1, 3, 0.6, 0.3, 0.4, seed=233806)
    emb = white(233807) < 0.006
    c.paint(emb, "ember")
    c.shade[emb] = 0.9
    return c.render(dither=0.45, grain=0.3, seed=233808)


@tex("floor_battle_mud", "Battlefield Mud", "floor", "military postapoc", "mud battlefield churned tracks shell crater war", "ground")
def floor_battle_mud():
    """Churned shell-torn mud: track marks, a crater lip, water and spent brass."""
    r = rng(233900)
    c = Canvas("mud")
    c.shade = 0.45 + (fbm(4, 5, 233901) - 0.5) * 0.3 + relief(fbm(6, 4, 233902), 3.0)
    lane = np.abs(wrapd(XX + 0.5 + (fbm(2, 3, 233905) - 0.5) * 6, 20)) < 4
    tr = lane & (np.abs(wrapd(XX + 0.5 + (fbm(2, 3, 233905) - 0.5) * 6, 20)) > 0.5)
    cleat = tr & (YY % 4 < 2)
    c.shade[cleat] -= 0.15
    c.shade[tr & (YY % 4 == 2)] += 0.08
    puddles(c, 233906, 0.08, "puddle", 6)
    for _ in range(7):
        x, y = int(r.integers(0, S)), int(r.integers(0, S))
        c.mat[y, x] = mat(c, "brass")
        c.mat[y, (x + 1) % S] = mat(c, "brass")
        c.shade[y, x] = 0.85
        c.shade[y, (x + 1) % S] = 0.55
    wet = fbm(3, 4, 233903) > 0.6
    c.paint(wet & (c.mat == 0), "mud_wet")
    return c.render(dither=0.5, grain=0.3, seed=233904)


# ---------------------------------------------------------------------------
# Natural walls and natural / rough ceilings (cliffs, ice, foliage, mines, caves)
# ---------------------------------------------------------------------------

PAL.update({
    "cliff":        ramp("1e1c1a 2e2b28 403c37 545049 6a655c 807a70 958e82", 8),
    "canyon":       ramp("3a1608 5a2410 7c3618 9c4a22 b8622e cc7a40 d89458", 8),
    "canyon_pale":  ramp("7a4a2a 9c6a44 b88a60 d0a87e", 5),
    "varnish":      ramp("1a0e08 2a1a10 3a2618", 3),
    "ice_wall":     ramp("0e2a44 1a4466 2a6288 4a86aa 74aaca a4cce2 d2ecf6", 8),
    "snow_wall":    ramp("5a6676 7a8696 9aa6b4 bcc6d0 d6dde4 e8ecf0", 7),
    "bark":         ramp("140e0a 22180f 342418 46321f 5a4229 6e5232", 7),
    "bark_red":     ramp("2a0e08 44180c 602414 7c3420 984632 ac5a42", 7),
    "foliage":      ramp("060e06 0e1c0c 182c12 223e18 2e5220 3e682a 528036", 8),
    "foliage_lt":   ramp("2e5220 466e2c 5e8a38 78a648 94c05a", 5),
    "jungle_leaf":  ramp("061408 0c2410 163818 204e20 2c662a 3c7e34 52983e", 8),
    "vine":         ramp("1a2a0e 2a4016 3a5820 4c6e2a", 4),
    "bamboo":       ramp("3a4a18 566a22 72882e 8ea43c a8bc50 c0d068", 7),
    "hedge":        ramp("0a1a0a 122a10 1c3c18 284e20 36622a 487836", 7),
    "reed":         ramp("3a3418 584e24 766a32 948642 ae9e56 c4b46c", 7),
    "cattail":      ramp("2a1408 442410 5e3418", 3),
    "reef":         ramp("0a1e2e 123048 1c4460 2a5a78 3c728e", 6),
    "sponge":       ramp("5a4a0a 8a7414 b49a24 d8be40", 4),
    "magma":        ramp("4a0a02 8a1a04 c83a08 f07818 ffb840 fff0a0", 6),
    "timber":       ramp("1e140a 30200f 443016 584020 6c502a 7e6034", 7),
    "timber_dk":    ramp("140c06 20160c 2e2012 3c2a18", 4),
    "earth_wall":   ramp("1e140c 2e2014 40301e 54402a 6a5236 7e6444", 7),
    "plank_wet":    ramp("1a140e 2a2118 3c3022 4e402e 60503a", 6),
    "sandbag":      ramp("3a3220 544a30 6e6242 887a54 a09266", 6),
    "sewer_brick":  ramp("1e1812 2e241a 403224 524030 645038", 6),
    "sewer_slime":  ramp("1a2408 2c3a0e 405216 566a20 6e8430", 6),
    "falls":        ramp("2a4a5e 46708a 6e98b0 98bed2 c4dcea e6f2f8", 8),
    "foam":         ramp("a4bcc8 c4d8e2 e2eef4", 3),
    "crystal_violet": ramp("2a0a48 46166e 682a96 9048c0 b878e2 e0b8fa", 6),
    "cave_rock":    ramp("121010 1c1a18 282522 36322e 46413b 57514a", 7),
    "canvas":       ramp("3a3422 544c34 6e6446 887e5a a09670 b6ac86", 7),
    "canvas_lit":   ramp("8a7e5a a49870 bcb088 d2c6a0", 4),
    "rope":         ramp("3a2e1a 5a4828 7a6438 9a8048", 4),
    "ceil_plank":   ramp("2a1c10 3e2a18 543a22 6a4c2e 7e5e3a", 6),
    "truss":        ramp("1a1c1e 2a2c30 3c4046 50545a 666a70", 6),
    "roof_dark":    ramp("0a0a0c 121214 1a1a1e", 3),
    "sky_gap":      ramp("6a8aa8 8eaac4 b6cee0 dcebf4", 4),
})


def fronds(c, r, n, name, lmin, lmax, spread=1.0, leaflet=3.0, gap=2, droop=0.04, angles=None, tone=0.0):
    """Feathery fronds (fern, palm, cycad): a stem with paired leaflets, lit toward the tip."""
    m = mat(c, name)
    for _ in range(n):
        x, y = r.uniform(0, S), r.uniform(0, S)
        a = r.uniform(*angles) if angles else r.uniform(0, 2 * math.pi)
        L = r.uniform(lmin, lmax)
        curve = r.uniform(-droop, droop)
        lift = r.normal(0, 0.05) + tone
        for k in range(int(L)):
            t = k / L
            a2 = a + curve * k
            px, py = x + math.cos(a2) * k, y + math.sin(a2) * k
            c.mat[int(py) % S, int(px) % S] = m
            c.shade[int(py) % S, int(px) % S] = 0.3 + t * 0.15 + lift
            if k % gap:
                continue
            w = (1 - t) * leaflet * spread + 0.6
            for sgn in (-1, 1):
                for j in range(1, int(w) + 1):
                    qx = px + math.cos(a2 + sgn * 1.0) * j
                    qy = py + math.sin(a2 + sgn * 1.0) * j
                    c.mat[int(qy) % S, int(qx) % S] = m
                    c.shade[int(qy) % S, int(qx) % S] = 0.42 + t * 0.25 + (j == int(w)) * 0.08 + lift - (sgn > 0) * 0.08
    return c


def leaf_wall(c, r, n, names, lmin, lmax, aspect=0.45, rib=True, base_dark=0.18):
    """A wall of overlapping lit leaves (drawn back to front), dark gaps between."""
    leaves(c, r, n, names, lmin, lmax, aspect, rib, tone=0.08)


def strata(seed, period, wobble=4.0, cells=2):
    """0..1 horizontal layering, wobbling, for cliffs and canyon walls."""
    k = max(1, round(S / period))
    return 0.5 + 0.5 * np.sin(2 * np.pi * (YY + wobble * fbm(cells, 3, seed)) * k / S)


@tex("wall_cliff", "Cliff Rock", "wall", "nature prehistoric military", "cliff rock face grey strata ledges mountain", "naturewalls")
def wall_cliff():
    """A weathered grey rock face: blocky strata, deep vertical joints, small ledges."""
    r = rng(240100)
    c = Canvas("cliff")
    cid, d1, d2 = voronoi(2, 3, 240101, jitter=0.9, warp=9.0, sx=1.0, sy=1.0)
    e = d2 - d1
    joint = (e < 1.0) & (fbm(8, 2, 240108) > 0.3)
    h = np.clip(e / 12, 0, 1) * 0.6 + (fbm(5, 5, 240102) - 0.5) * 0.9 + strata(240103, 16) * 0.2
    tone = r.normal(0, 0.06, int(cid.max()) + 1)
    c.shade = 0.5 + tone[cid] + h * 0.12 + relief(h, 3.0)
    c.shade[joint] = 0.15
    c.paint(joint, "rock_dark")
    ledge = (np.abs(((YY + 4 * fbm(2, 3, 240104)) % 16) - 1) < 0.8) & ~joint
    c.shade[ledge] += 0.15
    c.shade[shift(ledge, 1, 0) & ~ledge] -= 0.15
    lich = (fbm(10, 3, 240105) + (white(240106) - 0.5) * 0.3 > 0.78) & ~joint
    c.paint(lich, "lichen")
    st = np.zeros((S, S))
    for x in r.integers(0, S, 5):
        streak(st, r, x, r.integers(0, S), r.integers(10, 30), width=2, strength=0.6, wander=0.1)
    c.shade -= st * 0.08
    return c.render(dither=0.5, grain=0.3, seed=240107)


@tex("wall_canyon", "Canyon Wall", "wall", "nature ancient prehistoric", "canyon sandstone red orange strata desert cliff", "naturewalls")
def wall_canyon():
    """Red and orange sandstone in wavy layers, wind-cut ledges and dark desert varnish."""
    r = rng(240200)
    c = Canvas("canyon")
    s1 = strata(240201, 21, 5)
    s2 = strata(240202, 8, 2, 4)
    h = s1 * 0.6 + s2 * 0.25 + (fbm(6, 4, 240203) - 0.5) * 0.3
    c.shade = 0.45 + h * 0.25 + relief(h, 2.0) + (white(240204) - 0.5) * 0.06
    pale = (s1 > 0.8) & (fbm(8, 2, 240205) > 0.35)
    c.paint(pale, "canyon_pale")
    st = np.zeros((S, S))
    for x in r.integers(0, S, 6):
        streak(st, r, x, r.integers(0, S), r.integers(16, 40), width=int(r.integers(2, 5)), strength=0.8, wander=0.05)
    c.shade -= st * 0.12
    return c.render(dither=0.5, grain=0.25, seed=240206)


@tex("wall_ice", "Ice Wall", "wall", "nature prehistoric scifi", "ice wall blue glacier frozen cave cold", "naturewalls")
def wall_ice():
    """Glacier ice: blue depths, pale annual bands, trapped bubbles and white fractures."""
    r = rng(240300)
    c = Canvas("ice_wall")
    band = strata(240301, 13, 6)
    deep = fbm(3, 4, 240302)
    c.shade = 0.35 + deep * 0.3 + band * 0.12 + relief(fbm(5, 3, 240303), 1.5)
    gl = np.abs(wrapd(XX + YY, 20)) < 2
    c.shade[gl] += 0.12
    bub = (white(240304) < 0.02) & (deep > 0.45)
    c.shade[bub] = 0.95
    for x, y, a in ((10, 6, 1.2), (44, 30, 2.0), (30, 50, 0.8)):
        m = crack(r, x, y, 22, a, 0.4, 0.05)
        c.shade[m] = 0.9
        c.shade[shift(m, 1, 1) & ~m] -= 0.1
    return c.render(dither=0.45, grain=0.2, seed=240305)


@tex("wall_snow", "Snow Bank", "wall", "nature military prehistoric", "snow bank wall drift white cold winter", "naturewalls")
def wall_snow():
    """A cut snow bank: wind-packed layers, crusted ledges and blue shadow."""
    r = rng(240400)
    c = Canvas("snow_wall")
    s = strata(240401, 11, 5, 3)
    h = s * 0.4 + fbm(4, 4, 240402) * 0.6
    c.shade = 0.55 + (h - 0.5) * 0.3 + relief(h, 2.5) + (white(240403) - 0.5) * 0.05
    crust = (np.abs(((YY + 5 * fbm(3, 3, 240404)) % 16) - 2) < 0.7)
    c.shade[crust] += 0.12
    c.shade[shift(crust, 1, 0) & ~crust] -= 0.12
    sp = white(240405) < 0.02
    c.shade[sp] = 1.0
    return c.render(dither=0.4, grain=0.2, seed=240406)


@tex("wall_treeline", "Forest Edge", "wall", "nature hunting horror fantasy", "forest trees trunks woods edge foliage dark", "naturewalls")
def wall_treeline():
    """The edge of a wood: tall dark trunks among layered foliage."""
    r = rng(240500)
    c = Canvas("foliage")
    c.shade = 0.15 + (fbm(4, 3, 240501) - 0.5) * 0.15
    leaf_wall(c, r, 160, ("foliage",), 2.5, 4.0)
    for x0, w in ((6, 5), (27, 7), (49, 4)):
        lx = (XX - x0) % S
        tr = lx < w
        c.paint(tr, "bark")
        t = (lx + 0.5) / w * 2 - 1
        g = wood_grain(240502 + x0, YY, 10, 4.0)
        c.shade[tr] = (cyl(t) * 0.75 + (g - 0.5) * 0.12)[tr]
    leaf_wall(c, r, 60, ("foliage", "foliage_lt"), 2.2, 3.6)
    return c.render(dither=0.45, grain=0.25, seed=240503)


@tex("wall_jungle", "Jungle Foliage", "wall", "nature prehistoric hunting", "jungle foliage leaves dense vines green tropical", "naturewalls")
def wall_jungle():
    """A wall of broad tropical leaves, hanging vines and deep green shadow."""
    r = rng(240600)
    c = Canvas("jungle_leaf")
    c.shade = 0.12 + (fbm(4, 3, 240601) - 0.5) * 0.1
    leaf_wall(c, r, 70, ("jungle_leaf",), 4.0, 7.0, 0.42)
    vm = np.zeros((S, S), bool)
    for x in r.integers(0, S, 5):
        pts = [(x + math.sin(k * 0.5 + x) * 1.5, k * 4.0 - 4) for k in range(19)]
        vm |= Pen().line(pts, width=1).mask()
    c.paint(vm, "vine")
    c.shade[vm] = 0.55
    leaf_wall(c, r, 30, ("jungle_leaf",), 3.0, 5.0, 0.42)
    return c.render(dither=0.45, grain=0.2, seed=240602)


@tex("wall_ferns", "Fern Thicket", "wall", "prehistoric nature fantasy", "ferns thicket fronds prehistoric green jungle", "naturewalls")
def wall_ferns():
    """Dense arching tree-fern fronds, layer over layer."""
    r = rng(240700)
    c = Canvas("fern")
    c.shade = 0.02 + (fbm(4, 3, 240701) - 0.5) * 0.06
    fronds(c, r, 14, "fern", 14, 22, 1.0, 3.5, 2, 0.04, (0.3, 2.8), -0.15)
    fronds(c, r, 12, "fern", 12, 18, 1.0, 3.5, 2, 0.04, (0.3, 2.8), 0.05)
    return c.render(dither=0.4, grain=0.2, seed=240702)


@tex("wall_bamboo", "Bamboo Grove", "wall", "nature fantasy", "bamboo grove stalks green asia culms", "naturewalls")
def wall_bamboo():
    """Upright bamboo culms with pale nodes, crowded together, narrow leaves between."""
    r = rng(240800)
    c = Canvas("foliage")
    c.shade = 0.12 + (fbm(4, 3, 240801) - 0.5) * 0.1
    xs = [2, 11, 19, 30, 38, 47, 56]
    for i, x0 in enumerate(xs):
        w = int(r.integers(4, 7))
        lx = (XX - x0) % S
        cm = lx < w
        c.paint(cm, "bamboo")
        t = (lx + 0.5) / w * 2 - 1
        node = (YY + int(r.integers(0, 16))) % 16
        c.shade[cm] = (cyl(t) * 0.8 + 0.1 - (i % 2) * 0.08)[cm]
        nd = cm & (node == 0)
        c.shade[nd] = 0.75
        c.shade[cm & (node == 1)] -= 0.18
    for _ in range(40):
        x, y = r.uniform(0, S, 2)
        a = r.uniform(0.3, 1.2) * (1 if r.random() < 0.5 else -1)
        lm = Pen().line([(x, y), (x + math.cos(a) * 6, y + math.sin(a) * 6)], width=1).mask()
        c.paint(lm, "foliage_lt")
        c.shade[lm] = r.uniform(0.3, 0.7)
    return c.render(dither=0.4, grain=0.2, seed=240802)


@tex("wall_hedge", "Hedge", "wall", "nature urban horror fantasy", "hedge clipped green garden maze bush", "naturewalls")
def wall_hedge():
    """A clipped garden hedge: a dense mass of tiny leaves with soft hollows."""
    r = rng(240900)
    c = Canvas("hedge")
    form = fbm(3, 3, 240901)
    c.shade = 0.35 + (form - 0.5) * 0.25 + relief(form, 3.0)
    leaves(c, r, 700, ("hedge",), 1.0, 1.8, 0.6, rib=False, tone=0.07)
    c.shade += (form - 0.5) * 0.25
    hol = fbm(6, 3, 240902) < 0.28
    c.shade[hol] -= 0.15
    return c.render(dither=0.4, grain=0.2, seed=240903)


@tex("wall_reeds", "Reed Bed", "wall", "nature prehistoric ancient", "reeds marsh tall cattails swamp river", "naturewalls")
def wall_reeds():
    """Tall marsh reeds and cattails, close and swaying, water-dark at the roots."""
    r = rng(241000)
    c = Canvas("reed")
    c.shade = 0.15 + (fbm(4, 3, 241001) - 0.5) * 0.1
    m = mat(c, "reed")
    for _ in range(90):
        x = r.uniform(0, S)
        lean = int(r.integers(-6, 7)) / S
        v = r.uniform(0.35, 0.75)
        for y in range(S):
            xx = int(math.floor(x + lean * y)) % S
            c.mat[y, xx] = m
            c.shade[y, xx] = v - (y % 64) * 0.0
    for _ in range(9):
        x, y = r.uniform(0, S), r.uniform(0, S)
        ct = Pen().ellipse(x - 1.2, y, x + 1.2, y + 6).mask()
        c.paint(ct, "cattail")
        c.shade[ct] = (0.5 + (XX - x) * -0.08)[ct]
    blades(c, r, 60, "vine", 6, 14, 0.5, 0.3, 0.3, seed=241002)
    return c.render(dither=0.4, grain=0.2, seed=241003)


@tex("wall_redwood", "Giant Bark", "wall", "nature prehistoric fantasy hunting", "redwood bark giant tree trunk red fibrous", "naturewalls")
def wall_redwood():
    """The trunk of a giant tree: deep red fibrous bark in long furrowed ridges."""
    r = rng(241100)
    c = Canvas("bark_red")
    ridge = np.sin(2 * np.pi * (XX + 4 * fbm(2, 4, 241101, aspect=(1, 0.25))) * 7 / S)
    fib = fbm(16, 2, 241102, aspect=(1, 0.15))
    h = ridge * 0.6 + fib * 0.6
    c.shade = 0.5 + h * 0.18 + relief(h, 2.0)
    deep = ridge < -0.6
    c.shade[deep] -= 0.18
    c.paint(deep & (fbm(4, 3, 241103) > 0.55), "bark")
    moss = (fbm(5, 3, 241104) > 0.68) & ~deep
    c.paint(moss, "moss")
    return c.render(dither=0.45, grain=0.25, seed=241105)


@tex("wall_reef", "Reef Wall", "wall", "nature", "reef coral wall underwater sea sponge fish", "naturewalls")
def wall_reef():
    """An underwater reef face: coral heads, yellow sponges and fan weed in blue water light."""
    r = rng(241200)
    c = Canvas("reef")
    c.shade = 0.4 + (YY / S) * -0.1 + (fbm(4, 3, 241201) - 0.5) * 0.2
    rocks(c, 5, 5, 241202, "rock", keep=0.6, base=0.35, k=1.2)
    for name, n, rmin, rmax in (("coral_pink", 9, 2.5, 4.5), ("coral_orange", 7, 2.0, 4.0), ("sponge", 10, 1.4, 2.6), ("coral_purple", 6, 2.0, 3.5)):
        pebbles(c, r, n, rmin, rmax, name)
    for _ in range(4):
        x, y = r.uniform(0, S, 2)
        fronds(c, r, 1, "seaweed", 8, 12, 0.8, 2.0, 1, 0.06, (-2.2, -0.9))
    caust = (np.abs(np.sin(fbm(4, 3, 241203) * 20)) < 0.12)
    c.shade[caust] += 0.1
    return c.render(dither=0.45, grain=0.2, seed=241204)


@tex("wall_volcanic", "Volcanic Rock Wall", "wall", "nature prehistoric fantasy", "volcanic basalt lava magma glowing cracks black rock", "naturewalls")
def wall_volcanic():
    """Black basalt split by cracks still glowing with magma."""
    r = rng(241300)
    c = Canvas("basalt")
    cid, d1, d2 = voronoi(3, 3, 241301, jitter=0.9, warp=6.0)
    e = d2 - d1
    h = np.clip(e / 9, 0, 1) + (fbm(6, 4, 241302) - 0.5) * 0.5
    c.shade = 0.45 + h * 0.15 + relief(h, 2.5)
    hot = fbm(3, 3, 241306) > 0.45
    lava = (e < 1.1) & hot
    glow = (e < 2.4) & ~lava & hot
    c.paint(lava, "magma")
    c.shade[lava] = (0.7 + (white(241303) - 0.5) * 0.3)[lava]
    c.shade[glow] += 0.1
    c.paint(glow & (white(241304) < 0.4), "lava_crust")
    return c.render(dither=0.4, grain=0.25, seed=241305)


@tex("wall_mine", "Mine Shaft", "wall", "industrial nature postapoc horror ancient", "mine shaft timber posts rock tunnel support", "naturewalls")
def wall_mine():
    """Raw rock held back by heavy timber posts and a cap beam."""
    r = rng(241400)
    c = Canvas("cave_rock")
    h = fbm(4, 5, 241401)
    c.shade = 0.45 + (h - 0.5) * 0.35 + relief(h, 3.0)
    rocks(c, 6, 6, 241402, "cave_rock", keep=0.4, base=0.5, k=1.5)
    for x0 in (4, 36):
        post = rect(x0, 10, 7, 54)
        c.paint(post, "timber")
        g = wood_grain(241403 + x0, XX, 14, 5.0)
        c.shade[post] = (0.5 + (g - 0.5) * 0.15 + (((XX - x0) == 0) * 0.15) - (((XX - x0) == 6) * 0.15))[post]
        c.shade += emboss(post, 0, 0, 0.25, 2) * ~post
    cap = rect(0, 3, 64, 7)
    c.paint(cap, "timber")
    g = wood_grain(241404, YY, 14, 5.0)
    c.shade[cap] = (0.55 + (g - 0.5) * 0.15 + (YY == 3) * 0.15 - (YY == 9) * 0.18)[cap]
    c.shade += emboss(cap, 0, 0, 0.3, 2) * ~cap
    for x0 in (4, 36):
        stamp(c.shade, x0 + 3, 6, BOLT_HEAD, BOLT_SHADOW)
    return c.render(dither=0.45, grain=0.3, seed=241405)


@tex("wall_earth", "Earth Bank", "wall", "nature military prehistoric postapoc", "earth dirt bank soil roots stones dug wall embankment", "naturewalls")
def wall_earth():
    """A dug earth bank: brown soil strata with stones and hanging roots."""
    r = rng(241500)
    c = Canvas("earth_wall")
    s = strata(241501, 21, 4)
    h = fbm(4, 4, 241502) * 0.7 + s * 0.3
    c.shade = 0.45 + (h - 0.5) * 0.3 + relief(h, 2.0) + (white(241503) - 0.5) * 0.12
    pebbles(c, r, 18, 1.2, 2.6, "pebble")
    for _ in range(7):
        x, y = r.uniform(0, S, 2)
        pts = [(x + math.sin(k) * 1.2, y + k * 2.5) for k in range(6)]
        rm = Pen().line(pts, width=1).mask()
        c.paint(rm, "root")
        c.shade[rm] = 0.6
    return c.render(dither=0.5, grain=0.3, seed=241504)


@tex("wall_trench", "Trench Revetment", "wall", "military postapoc", "trench wall planks stakes mud war revetment", "naturewalls")
def wall_trench():
    """A trench wall held back by muddy planks and stakes, earth bulging between."""
    r = rng(241600)
    c = Canvas("earth_wall")
    plain_noise(c, 241601, 0.4, 0.3, 0.1)
    pl = (YY % 8 < 7) & (YY < 48)
    c.paint(pl, "plank_wet")
    row = YY // 8
    tone = r.normal(0, 0.06, 8)
    g = wood_grain(241602, YY, 30, 7.0)
    c.shade[pl] = (0.5 + tone[row % 8] + (g - 0.5) * 0.12 + (YY % 8 == 0) * 0.1 - (YY % 8 == 6) * 0.12)[pl]
    gaps = pl & (fbm(8, 2, 241603) > 0.72)
    c.paint(gaps, "earth_wall")
    c.shade[gaps] = 0.25
    for x0 in (14, 46):
        st = rect(x0, 0, 4, 64)
        c.paint(st, "timber_dk")
        c.shade[st] = (0.5 + ((XX - x0) == 0) * 0.2 - ((XX - x0) == 3) * 0.2)[st]
        c.shade += emboss(st, 0, 0, 0.25, 2) * ~st
    bags = (YY >= 48)
    bid, face, ux, uy = brick_layout(16, 8, 1, 8, 0)
    bg = bags & face
    c.paint(bg, "sandbag")
    t = (uy + 0.5) / 7 * 2 - 1
    c.shade[bg] = (cyl(t) * 0.8 + 0.1 + (white(241604) - 0.5) * 0.1)[bg]
    c.shade[bags & ~face] = 0.15
    sp = np.zeros((S, S))
    for x in r.integers(0, S, 10):
        streak(sp, r, x, r.integers(0, 48), r.integers(4, 12), width=1, strength=0.6, wander=0.1)
    c.shade -= sp * 0.12
    return c.render(dither=0.5, grain=0.3, seed=241605)


@tex("wall_sewer", "Sewer Brick", "wall", "urban horror industrial", "sewer brick slime wet tunnel water line dark", "naturewalls")
def wall_sewer():
    """Old sewer brickwork: black with damp, a green slime tide line and drips."""
    r = rng(241700)
    c = Canvas("mortar_dark")
    bid, face, ux, uy = brick_layout(16, 8, 1, 8, 0)
    c.paint(face, "sewer_brick")
    tone = r.normal(0, 0.07, int(bid.max()) + 1)
    c.shade = np.where(face, 0.5 + tone[bid], 0.25) + relief(np.where(face, 1.0, 0.0), 0.12)
    c.shade += (fbm(8, 3, 241701) - 0.5) * 0.15
    tide = 40 + 3 * np.sin(2 * np.pi * XX / S * 2) + 2 * fbm(4, 2, 241702)
    below = YY > tide
    slime = below | (np.abs(YY - tide) < 2)
    c.paint(slime & (white(241703) < 0.85), "sewer_slime")
    c.shade[below] -= 0.12
    c.shade[np.abs(YY - tide) < 1] += 0.2
    st = np.zeros((S, S))
    for x in r.integers(0, S, 12):
        streak(st, r, x, r.integers(0, 30), r.integers(8, 24), width=1, strength=0.8, wander=0.08)
    dr = st > 0.3
    c.paint(dr & ~below, "sewer_slime")
    c.shade[dr] += 0.08
    c.shade[(white(241704) < 0.02) & (st > 0.1)] += 0.3
    return c.render(dither=0.5, grain=0.25, seed=241705)


@tex("wall_waterfall", "Waterfall", "wall", "nature fantasy prehistoric", "waterfall falling water spray cascade river cliff", "naturewalls")
def wall_waterfall():
    """A sheet of falling water: streaks of white and blue over darker rock."""
    r = rng(241800)
    c = Canvas("falls")
    col = fbm(12, 3, 241801, aspect=(1, 0.06))
    c.shade = 0.35 + col * 0.45
    for _ in range(40):
        x = int(r.integers(0, S))
        y0 = int(r.integers(0, S))
        L = int(r.integers(10, 40))
        ys = (np.arange(y0, y0 + L)) % S
        c.shade[ys, x] += np.linspace(0.1, 0.35, L)
    fm = (white(241802) < 0.12) & (col > 0.55)
    c.paint(fm, "foam")
    c.shade[fm] = 0.7
    return c.render(dither=0.4, grain=0.25, seed=241804)


@tex("wall_crystal", "Crystal Cave", "wall", "fantasy scifi nature", "crystal cave glowing violet gems rock magic", "naturewalls")
def wall_crystal():
    """Dark cave rock broken open by clusters of glowing violet crystal."""
    r = rng(241900)
    c = Canvas("cave_rock")
    h = fbm(4, 5, 241901)
    c.shade = 0.42 + (h - 0.5) * 0.3 + relief(h, 3.0)
    for _ in range(5):
        cx, cy = r.uniform(0, S, 2)
        for _ in range(int(r.integers(3, 6))):
            a = r.uniform(-2.6, -0.5)
            L = r.uniform(7, 15)
            w = r.uniform(1.8, 3.0)
            tip = (cx + math.cos(a) * L, cy + math.sin(a) * L)
            pa = (cx + math.cos(a + 1.57) * w, cy + math.sin(a + 1.57) * w)
            pb = (cx - math.cos(a + 1.57) * w, cy - math.sin(a + 1.57) * w)
            mid = ((pa[0] + tip[0]) / 2, (pa[1] + tip[1]) / 2)
            m = Pen().poly([pa, tip, pb]).mask()
            lit = Pen().poly([pa, tip, (cx, cy)]).mask() & m
            c.paint(m, "crystal_violet")
            c.shade[m] = 0.5
            c.shade[lit] = 0.75
            c.shade[m & ~erode(m)] += 0.1
        glow = (np.hypot(wrapd(XX + 0.5, cx), wrapd(YY + 0.5, cy)) < 9) & (c.mat == 0)
        c.shade[glow] += 0.08
    return c.render(dither=0.4, grain=0.25, seed=241902)


@tex("ceil_cave", "Cave Ceiling", "ceiling", "nature fantasy prehistoric horror", "cave ceiling rock stalactites dark wet", "naturewalls")
def ceil_cave():
    """Rock overhead, studded with the dripping tips of stalactites."""
    r = rng(242000)
    c = Canvas("cave_rock")
    h = fbm(3, 5, 242001)
    c.shade = 0.48 + (h - 0.5) * 0.35 + relief(h, 3.0)
    for _ in range(14):
        x, y, rad = r.uniform(0, S), r.uniform(0, S), r.uniform(1.5, 3.5)
        d = np.hypot(wrapd(XX + 0.5, x), wrapd(YY + 0.5, y))
        tipm = d < rad
        c.shade[tipm] = (0.45 + (1 - d / rad) * 0.4 - (wrapd(XX + 0.5, x) + wrapd(YY + 0.5, y)) * 0.05)[tipm]
        c.shade[(d < rad + 1) & ~tipm] -= 0.1
        c.shade[(np.abs(wrapd(XX + 0.5, x)) < 0.6) & (np.abs(wrapd(YY + 0.5, y)) < 0.6)] = 0.95
    return c.render(dither=0.5, grain=0.3, seed=242002)


@tex("ceil_mine", "Mine Ceiling", "ceiling", "industrial nature horror ancient", "mine ceiling timber lagging boards beams rock", "naturewalls")
def ceil_mine():
    """Rough lagging boards laid across timber caps, rock showing in the gaps."""
    r = rng(242100)
    c = Canvas("cave_rock")
    plain_noise(c, 242101, 0.3, 0.2, 0.1)
    bd = (XX % 8 < 7)
    c.paint(bd, "timber")
    tone = r.normal(0, 0.07, 8)
    g = wood_grain(242102, XX, 30, 6.0)
    c.shade[bd] = (0.45 + tone[XX // 8] + (g - 0.5) * 0.15)[bd]
    miss = bd & ((XX // 8) == 5) & (YY > 20) & (YY < 44)
    c.paint(miss, "cave_rock")
    c.shade[miss] = 0.25
    for y0 in (8, 40):
        cap = rect(0, y0, 64, 6)
        c.paint(cap, "timber_dk")
        c.shade[cap] = (0.55 + (YY == y0) * 0.15 - (YY == y0 + 5) * 0.2)[cap]
        c.shade += emboss(cap, 0, 0, 0.25, 2) * ~cap
    return c.render(dither=0.45, grain=0.3, seed=242103)


@tex("ceil_tent", "Canvas Tent", "ceiling", "military hunting postapoc medieval", "tent canvas ceiling fabric ridge pole seams", "naturewalls")
def ceil_tent():
    """Canvas overhead, sagging between seams, a ridge pole down the middle, daylight glowing through."""
    r = rng(242200)
    c = Canvas("canvas")
    sag = np.cos(2 * np.pi * XX / 32)
    c.shade = 0.5 + sag * 0.08 + (fbm(4, 3, 242201) - 0.5) * 0.12 + (fbm(32, 1, 242202) - 0.5) * 0.05
    weave = ((XX + YY) % 2 == 0)
    c.shade[weave] += 0.03
    c.shade += (fbm(2, 3, 242203) - 0.5) * 0.2
    seam = (XX % 32 == 0) | (XX % 32 == 31)
    c.shade[seam] -= 0.15
    c.shade[(XX % 32 == 1)] += 0.06
    pole = rect(14, 0, 4, 64)
    c.paint(pole, "timber")
    c.shade[pole] = (0.5 + (XX == 14) * 0.18 - (XX == 17) * 0.2)[pole]
    c.shade += emboss(pole, 0, 0, 0.2, 2) * ~pole
    for y in (12, 44):
        tie = rect(13, y, 6, 2)
        c.paint(tie, "rope")
        c.shade[tie] = 0.6
    st = (white(242204) < 0.006)
    c.shade[st] -= 0.2
    return c.render(dither=0.45, grain=0.2, seed=242205)


@tex("ceil_wood", "Plank Ceiling", "ceiling", "medieval urban hunting fantasy ancient", "wood ceiling planks boards joists cabin", "naturewalls")
def ceil_wood():
    """Boards laid across heavy joists, dark knots and a little soot."""
    r = rng(242300)
    c = Canvas("ceil_plank")
    row = YY // 8
    bd = YY % 8 < 7
    tone = r.normal(0, 0.06, 8)
    g = wood_grain(242301, YY, 26, 7.0)
    c.shade = np.where(bd, 0.5 + tone[row % 8] + (g - 0.5) * 0.15, 0.15)
    for k in range(5):
        knot(c, r.uniform(0, S), r.uniform(0, S), bd, 1.8, 1.0, 0.3)
    for x0 in (8, 40):
        j = rect(x0, 0, 6, 64)
        c.paint(j, "timber_dk")
        c.shade[j] = (0.55 + (XX == x0) * 0.2 - (XX == x0 + 5) * 0.2 + (wood_grain(242302, XX, 8, 3.0) - 0.5) * 0.1)[j]
        c.shade += emboss(j, 0, 0, 0.25, 2) * ~j
    grime(c, 242303, 0.55, 0.3)
    return c.render(dither=0.45, grain=0.25, seed=242304)


@tex("ceil_rafters", "Warehouse Rafters", "ceiling", "industrial urban postapoc", "rafters truss steel roof warehouse factory dark", "naturewalls")
def ceil_rafters():
    """Looking up into a dark roof: steel trusses across corrugated sheets."""
    r = rng(242400)
    c = Canvas("roof_dark")
    corr = np.sin(2 * np.pi * XX / 4)
    c.paint(np.ones((S, S), bool), "truss")
    c.shade = 0.26 + corr * 0.08 + (fbm(4, 3, 242401) - 0.5) * 0.1
    for y0 in (6, 38):
        chord = rect(0, y0, 64, 3) | rect(0, y0 + 17, 64, 3)
        web = np.zeros((S, S), bool)
        for x in range(0, 64, 16):
            web |= Pen().line([(x, y0 + 2), (x + 8, y0 + 18)], width=2).line([(x + 8, y0 + 18), (x + 16, y0 + 2)], width=2).mask()
        t = (chord | web)
        c.shade[t] = 0.55
        c.shade[t & ~shift(t, 1, 0)] += 0.15
        c.shade += emboss(t, 0, 0.15, 0.1, 1) * ~t
    return c.render(dither=0.4, grain=0.2, seed=242402)


@tex("ceil_canopy", "Forest Canopy", "ceiling", "nature prehistoric hunting fantasy", "canopy leaves overhead forest jungle sky gaps", "naturewalls")
def ceil_canopy():
    """Looking up through layered leaves, with bright gaps of sky."""
    r = rng(242500)
    c = Canvas("sky_gap")
    c.shade = 0.6 + (fbm(4, 3, 242501) - 0.5) * 0.3
    gaps = fbm(4, 4, 242502) > 0.7
    c.paint(np.ones((S, S), bool), "foliage")
    c.shade = 0.12 + (fbm(4, 3, 242501) - 0.5) * 0.1
    leaves(c, r, 330, ("foliage", "foliage", "foliage_lt", "jungle_leaf"), 2.5, 4.5, 0.5)
    holes = gaps & (fbm(10, 2, 242503) > 0.45)
    c.paint(holes, "sky_gap")
    c.shade[holes] = 0.75
    branch = Pen().line([(0, 40), (20, 34), (40, 38), (64, 30)], width=3).line([(20, 34), (30, 18), (34, 0)], width=2).mask()
    c.paint(branch, "bark")
    c.shade[branch] = 0.25
    return c.render(dither=0.4, grain=0.2, seed=242504)


# ---------------------------------------------------------------------------
# Ancient, Bronze Age, medieval and fantasy walls, floors and ceilings
# ---------------------------------------------------------------------------

PAL.update({
    "castle":       ramp("26272a 37393c 4a4c50 5e6064 74767a 8a8c8e", 7),
    "dungeon":      ramp("121412 1c1e1a 282a24 34362e 42443a 525446", 7),
    "egypt_stone":  ramp("6a5434 86704a 9e8860 b6a078 cab690 dccaa6", 8),
    "egypt_cut":    ramp("3a2c18 54422a 6a5636", 4),
    "paint_ochre":  ramp("6a3a10 8e541a a8702a c08c3e", 4),
    "paint_egblue": ramp("0e3a5a 1a5a80 2c7aa0 4c9cbe", 4),
    "paint_egred":  ramp("5a160c 7e2414 a03820 b85030", 4),
    "paint_black":  ramp("141210 201c18 2c2620", 3),
    "egypt_plaster": ramp("9a8a6a b4a482 cabc9c dcd0b2 e8dfc6", 6),
    "mudbrick":     ramp("4a3420 62482e 7a5e3e 927452 a8886a b89a7c", 7),
    "mud_mortar":   ramp("3a2a1a 4e3a26 604a32", 3),
    "glaze_lapis":  ramp("0a1e4a 122c6a 1c3e88 2c54a4 4670bc 6a8ed0", 7),
    "glaze_gold":   ramp("5a400a 86621a b0882a d4ae44 ecd070", 5),
    "glaze_white2": ramp("8a8a80 b4b4a8 d6d6cc", 3),
    "tuff":         ramp("4a4436 625a48 7a705a 92886e a89e84", 6),
    "roman_brick":  ramp("4a1c10 662816 823620 9a4630 ae5840", 6),
    "fresco_red":   ramp("5a120a 7e1e10 a2301a c04826", 4),
    "fresco_blue":  ramp("1e4a6a 2c6688 4486a8 66a6c4 94c6dc", 5),
    "fresco_ochre": ramp("8a6420 aa8030 c69c44 dcb862", 4),
    "fresco_ground": ramp("9a8a6c b6a684 cec09e e2d6b8", 5),
    "boulder":      ramp("2e2a24 423c34 585046 6e665a 857c6e 9a9282", 7),
    "indus_brick":  ramp("4a2212 662e18 7e3c20 96502c aa643a", 6),
    "daub":         ramp("5a4a34 74624a 8c7a5e a49274 b8a888 c8ba9c", 7),
    "wattle":       ramp("2a1c0e 3e2a16 54381e 6a4828", 4),
    "jp_plaster":   ramp("9a9a92 b8b8ae d2d2c8 e4e4da", 5),
    "jp_timber":    ramp("140e0a 201812 2e221a 3c2e22", 4),
    "stave":        ramp("1e140c 2e2014 42301e 58402a 6c5236 7e6242", 7),
    "ruin_stone":   ramp("2a2e26 3a4034 4c5444 5e6654 72786a", 6),
    "relief":       ramp("4e483c 6a6252 847c6a 9e967e b6ae96 cac2aa", 7),
    "bone":         ramp("3a3428 5a5240 7a7058 9a9076 b8ae92 d0c6aa", 7),
    "crypt":        ramp("1e1e1c 2c2c28 3c3c36 4e4e46 626258 76766a", 7),
    "tapestry_red": ramp("3a0a0e 5a1218 7a1c22 98282e b03a3a", 5),
    "tapestry_gold": ramp("5a420e 7e6018 a28226 c2a43c", 4),
    "tapestry_blue": ramp("0e1a3a 182a5a 243e7a 34549a", 4),
    "leather":      ramp("1e0e06 2e180c 422412 563218 6a4220 7e5430", 7),
    "wrought":      ramp("0a0a0c 16161a 222226 32323a 46464e", 5),
    "rune_glow":    ramp("0a2a3a 105a6a 1a8a9a 40c0c8 9af0f0", 5),
    "rune_stone":   ramp("14161c 1e2028 2a2c36 383a44 484a54", 6),
    "cobble":       ramp("1e1c1a 2e2b28 403c38 54504a 68635c 7c766e", 7),
    "pave_brick":   ramp("3a1810 562418 72321e 8a4228 a0543a", 6),
    "tessera_w":    ramp("8a867a aaa698 c8c4b4 dedacc", 4),
    "tessera_k":    ramp("141414 22221f 302f2b", 3),
    "tessera_r":    ramp("5a1a10 7e2a1a a04026", 3),
    "tessera_o":    ramp("8a5a1c a87428 c49040", 3),
    "tessera_b":    ramp("1a3448 284c66 3c6684", 3),
    "tessera_g":    ramp("1e3a22 2c5232 406a44", 3),
    "parquet":      ramp("3a200e 562e14 6e3e1c 864e26 9a5e30 ac6e3c", 7),
    "carpet_red":   ramp("2e080a 480e12 64161a 7e2024 962c2c", 5),
    "carpet_gold":  ramp("5a400e 7e5c18 a07a26 bc9636", 4),
    "carpet_navy":  ramp("0a0e22 121a36 1c264a 28345e", 4),
    "carpet_worn":  ramp("3a2a26 4e3a34 624a42 765a50", 4),
    "temple_floor": ramp("6a6458 868070 a09a88 b8b2a0 cec8b6 e0dcce", 7),
    "temple_inlay": ramp("3a1a0a 5a2c12 7a4020 9a5830", 4),
    "rushes":       ramp("3a3418 544a22 6e622e 887a3c a0924e b4a662", 7),
    "reed_mat":     ramp("4a3a1c 66522a 806a3a 9a844c b29c60", 6),
    "vault":        ramp("2a2824 3a3730 4c4840 5e5a50 726c60 868070", 7),
    "vault_rib":    ramp("4e4a40 6a6456 867e6e a09886", 5),
    "vault_blue":   ramp("0a1430 101e44 182a58 22386c", 4),
    "star_gold":    ramp("8a6a1a b08c2a d4b040 f0d468", 4),
    "coffer":       ramp("2e2a22 443e32 5c5444 746a58 8a806c a0967e", 7),
})


def frieze_band(c, y0, h, name, pattern, base=0.6, depth=0.25):
    """A horizontal carved band: `pattern` is a mask builder (x, y local) -> bool raised parts."""
    band = (YY >= y0) & (YY < y0 + h)
    ly = YY - y0
    m = band & pattern(XX, ly)
    c.paint(band, name)
    c.shade[band] = base - 0.12
    c.shade[m] = base + 0.05
    c.shade += emboss(m, 0.1, depth * 0.6, 0.15) * band
    c.shade[band & (ly == 0)] += 0.12
    c.shade[band & (ly == h - 1)] -= 0.15
    return band, m


def meander(px, py, cell=8):
    """A Greek-key style step fret, as a function of local coordinates (cell 8 px)."""
    x = px % (cell * 2)
    y = py
    key = (y == 1) | ((x == 1) & (y >= 1) & (y <= 6)) | ((y == 6) & (x >= 1) & (x <= 12)) | \
          ((x == 12) & (y >= 3) & (y <= 6)) | ((y == 3) & (x >= 5) & (x <= 12)) | ((x == 5) & (y >= 3) & (y <= 4))
    return key


def glyph(pen, k, x, y, s=6):
    """One of a dozen made-up pictogram signs drawn into a cell of size s at (x, y)."""
    h = s / 2
    if k == 0:   # eye-and-brow
        pen.ellipse(x + 0.5, y + h - 1.5, x + s - 0.5, y + h + 1.5).line([(x, y + 1), (x + s, y + 1)])
    elif k == 1:  # water zigzag
        pen.line([(x, y + h), (x + 1.5, y + h - 1.5), (x + 3, y + h), (x + 4.5, y + h - 1.5), (x + s, y + h)])
    elif k == 2:  # loop-cross
        pen.ellipse(x + h - 1.5, y, x + h + 1.5, y + 3).line([(x + h, y + 3), (x + h, y + s)]).line([(x + 1, y + 3.5), (x + s - 1, y + 3.5)])
    elif k == 3:  # bird
        pen.poly([(x + 1, y + 2), (x + 3, y + 1), (x + 5, y + 3), (x + 5, y + 5), (x + 2, y + 5)]).line([(x + 2, y + 5), (x + 2, y + s)])
    elif k == 4:  # reed leaf
        pen.poly([(x + h - 1, y + s), (x + h, y), (x + h + 1, y + s)])
    elif k == 5:  # sun disc
        pen.ellipse(x + 1, y + 1, x + s - 1, y + s - 1)
    elif k == 6:  # wavy snake
        pen.line([(x, y + s - 1), (x + 2, y + 1), (x + 4, y + s - 1), (x + s, y + 1)])
    elif k == 7:  # bowl
        pen.poly([(x, y + h), (x + s, y + h), (x + s - 1, y + s - 1), (x + 1, y + s - 1)])
    elif k == 8:  # hand
        pen.poly([(x, y + h + 1), (x + s, y + h), (x + s, y + s - 1), (x, y + s - 1)])
    elif k == 9:  # house plan
        pen.line([(x + 1, y + 1), (x + s - 1, y + 1), (x + s - 1, y + s - 1), (x + 1, y + s - 1), (x + 1, y + h)])
    elif k == 10:  # twisted flax
        pen.ellipse(x + 1, y, x + s - 1, y + h).ellipse(x + 1, y + h, x + s - 1, y + s)
    else:         # standing figure
        pen.ellipse(x + h - 1, y, x + h + 1, y + 2).line([(x + h, y + 2), (x + h, y + s - 2)]).line([(x + h, y + s - 2), (x + 1, y + s)]).line(
            [(x + h, y + s - 2), (x + s - 1, y + s)]).line([(x + 1, y + 3), (x + s - 1, y + 3)])
    return pen


def figure(pen, x, y, h=16, facing=1, arms=0):
    """A flat painted figure in profile (head, torso, kilt, legs) for frieze paintings."""
    f = facing
    pen.ellipse(x - 2, y, x + 2, y + 4)
    pen.poly([(x - 2, y + 4), (x + 2, y + 4), (x + 1.5, y + h * 0.55), (x - 1.5, y + h * 0.55)])
    pen.poly([(x - 2.5, y + h * 0.55), (x + 2.5, y + h * 0.55), (x + 3, y + h * 0.75), (x - 3, y + h * 0.75)])
    pen.line([(x - 1, y + h * 0.75), (x - 1 - f * 2, y + h)], width=1).line([(x + 1, y + h * 0.75), (x + 1 + f * 2, y + h)], width=1)
    pen.line([(x, y + 6), (x + f * 5, y + 6 - arms * 3)], width=1)
    return pen


@tex("wall_castle", "Castle Wall", "wall", "medieval fantasy", "castle stone wall grey blocks keep fortress", "ancient")
def wall_castle():
    """Big weathered grey castle blocks, damp low down, with a dark putlog hole."""
    r = rng(250100)
    c = Canvas("mortar_dark")
    bid, ux, uy, bw, bh, n = course_layout(r, [20, 22, 22], [24, 28, 32, 36])
    face, ed = block_faces(ux, uy, bw, bh, 1)
    c.paint(face, "castle")
    fc = dress_stone(c, r, 250101, bid, n, face, ed, base=0.55, bevel=3.0, tone=0.08, rough=0.45, chip=0.8, k=1.3)
    damp = (YY > 44) & (fbm(6, 3, 250102) > 0.45)
    c.shade[damp] -= 0.08
    moss = damp & ~fc & (white(250103) < 0.7)
    c.paint(moss, "moss")
    hole = rect(40, 28, 4, 4)
    c.shade[hole] = 0.05
    c.shade[shift(hole, -1, 0) & ~hole] += 0.1
    specks(c, 250104, 0.05, 0.12, fc)
    return c.render(dither=0.5, grain=0.3, seed=250105)


@tex("wall_dungeon", "Dungeon Wall", "wall", "medieval fantasy horror", "dungeon wall stone wet dark rubble shackle", "ancient")
def wall_dungeon():
    """Rough dark rubble stone, wet and slimed, an iron ring set in the wall."""
    r = rng(250200)
    c = Canvas("mortar_dark")
    cid, d1, d2 = voronoi(5, 6, 250201, jitter=0.8, warp=2.5, sx=1.0, sy=1.3)
    e = d2 - d1
    face = e > 1.3
    c.paint(face, "dungeon")
    h = np.where(face, np.sqrt(np.clip((e - 1.3) / 3.5, 0, 1)) + (fbm(8, 3, 250202) - 0.5) * 0.5, -0.3)
    tone = r.normal(0, 0.07, int(cid.max()) + 1)
    c.shade = np.where(face, 0.45 + tone[cid], 0.15) + h * 0.12 + relief(h, 1.8)
    st = np.zeros((S, S))
    for x in r.integers(0, S, 10):
        streak(st, r, x, r.integers(0, S), r.integers(10, 30), width=1, strength=0.8, wander=0.1)
    wet = st > 0.3
    c.paint(wet & face, "slime")
    c.shade[wet] = (c.shade + 0.05)[wet]
    c.shade[(white(250203) < 0.02) & wet] += 0.3
    ring_d = np.hypot(wrapd(XX + 0.5, 32), wrapd(YY + 0.5, 30))
    ring = (ring_d > 2.5) & (ring_d < 4.2) & (YY > 28)
    plate = rect(30, 25, 5, 4)
    c.paint(ring | plate, "iron_black")
    c.shade[plate] = 0.5
    c.shade[ring] = (0.55 - wrapd(YY + 0.5, 30) * 0.05)[ring]
    c.shade += emboss(ring | plate, 0.15, 0.1, 0.2) * ~(ring | plate)
    rs = (YY > 32) & (np.abs(XX - 32) < 3) & (white(250204) < 0.4) & face
    c.paint(rs, "rust_stain")
    return c.render(dither=0.5, grain=0.3, seed=250205)


@tex("wall_egypt", "Hieroglyph Wall", "wall", "ancient fantasy", "egypt hieroglyphs sandstone carved temple columns ochre blue", "ancient")
def wall_egypt():
    """Sandstone blocks cut with columns of picture-signs, traces of blue and ochre paint."""
    r = rng(250300)
    c = Canvas("egypt_stone")
    bid, ux, uy, bw, bh, n = course_layout(r, [16, 16, 16, 16], [32], offsets=[0, 0, 0, 0])
    face, ed = block_faces(ux, uy, bw, bh, 1)
    c.paint(~face, "mortar_sand")
    dress_stone(c, r, 250301, bid, n, face, ed, base=0.6, bevel=2.0, tone=0.04, rough=0.2, chip=0.4, k=0.8)
    pen = Pen()
    k = 0
    for col in range(5):
        x = 3 + col * 13
        for row in range(7):
            glyph(pen, (col * 5 + row * 7 + int(r.integers(0, 3))) % 12, x, 2 + row * 9, 7)
            k += 1
    cut = pen.mask()
    c.paint(cut, "egypt_cut")
    c.shade[cut] = 0.45
    c.shade[shift(cut, 1, 1) & ~cut] += 0.1
    div = np.zeros((S, S), bool)
    for col in range(5):
        div |= rect(col * 13 + 1, 0, 1, 64)
    c.shade[div] -= 0.12
    blue = cut & (fbm(4, 3, 250302) > 0.5) & (white(250303) < 0.7)
    c.paint(blue, "paint_egblue")
    ochre = cut & ~blue & (fbm(4, 3, 250304) > 0.6)
    c.paint(ochre, "paint_ochre")
    grime(c, 250305, 0.55, 0.2)
    return c.render(dither=0.4, grain=0.25, seed=250306)


@tex("wall_egypt_paint", "Tomb Painting", "wall", "ancient fantasy", "egypt tomb painting plaster figures frieze colour", "ancient")
def wall_egypt_paint():
    """Smooth tomb plaster painted with a register of striding figures between coloured bands."""
    r = rng(250400)
    c = Canvas("egypt_plaster")
    plaster_wall(c, 250401, 0.62, "egypt_plaster")
    for y0, h, name in ((0, 3, "paint_egblue"), (3, 2, "paint_egred"), (36, 2, "paint_egred"), (38, 3, "paint_egblue"),
                        (58, 6, "paint_black")):
        b = rect(0, y0, 64, h)
        c.paint(b, name)
        c.shade[b] = 0.55
    for i, x in enumerate((8, 24, 40, 56)):
        pen = figure(Pen(), x, 12, 23, 1, i % 2)
        m = pen.mask()
        skin = m & (YY < 18)
        c.paint(m, "paint_egred")
        c.shade[m] = 0.5
        kilt = m & (YY >= 24) & (YY < 30)
        c.paint(kilt, "egypt_plaster")
        c.shade[kilt] = 0.85
        hair = m & (YY < 14)
        c.paint(hair, "paint_black")
        c.shade[hair] = 0.4
    gl = Pen()
    for i in range(8):
        glyph(gl, (i * 5) % 12, 2 + i * 8, 43, 6)
    gm = gl.mask()
    c.paint(gm, "paint_black")
    c.shade[gm] = 0.5
    flake = (fbm(8, 3, 250402) + (white(250403) - 0.5) * 0.3 > 0.82)
    c.paint(flake, "egypt_stone")
    c.shade[flake] = 0.5
    return c.render(dither=0.35, grain=0.2, seed=250404)


@tex("wall_mudbrick", "Mud Brick", "wall", "ancient prehistoric postapoc", "mudbrick adobe sun dried clay straw wall", "ancient")
def wall_mudbrick():
    """Sun-dried mud bricks with straw flecks, worn soft, with a patch of mud render."""
    r = rng(250500)
    c = Canvas("mud_mortar")
    bid, face, ux, uy = brick_layout(16, 8, 2, 8, 0)
    c.paint(face, "mudbrick")
    tone = r.normal(0, 0.05, int(bid.max()) + 1)
    h = np.where(face, 1.0, 0.0)
    soft = fbm(8, 3, 250501)
    c.shade = np.where(face, 0.52 + tone[bid], 0.32) + relief(h + soft * 0.5, 0.4) + (soft - 0.5) * 0.15
    straw = face & (white(250502) < 0.05)
    c.shade[straw] += 0.18
    render = keep_big(blob_mask(250503, 0.22, 3, 4), 1)
    c.paint(render, "mudbrick")
    c.shade[render] = (0.6 + (fbm(16, 2, 250504) - 0.5) * 0.1)[render]
    c.shade += emboss(render, 0.08, 0.08, 0.1)
    for x, y, a in ((20, 10, 1.4), (48, 40, 1.8)):
        draw_crack(c, crack(r, x, y, 14, a, 0.4, 0.05), 0.25, 0.05)
    return c.render(dither=0.45, grain=0.25, seed=250505)


@tex("wall_glazed_brick", "Glazed Gate Brick", "wall", "ancient fantasy", "glazed brick blue lapis gold beast relief babylon gate", "ancient")
def wall_glazed_brick():
    """Deep blue glazed bricks with a striding golden beast in relief and a band of rosettes."""
    r = rng(250600)
    c = Canvas("mortar_sand")
    bid, face, ux, uy = brick_layout(8, 4, 1, 4, 0)
    c.paint(face, "glaze_lapis")
    tone = r.normal(0, 0.05, int(bid.max()) + 1)
    c.shade = np.where(face, 0.5 + tone[bid], 0.45)
    c.shade[face & (uy == 0)] += 0.1
    beast = Pen().poly([(8, 34), (14, 28), (30, 27), (44, 28), (50, 24), (54, 22), (57, 25), (55, 30), (50, 32), (48, 40), (45, 40), (44, 34),
                        (32, 34), (28, 41), (25, 41), (24, 35), (16, 36), (14, 41), (11, 41), (11, 36)]).line([(8, 34), (3, 28), (2, 24)], width=2).mask()
    c.paint(beast, "glaze_gold")
    c.shade[beast] = (0.55 + (face * 0.08) - (~face * 0.15))[beast]
    c.shade += emboss(beast, 0.15, 0.15, 0.2)
    ros = np.zeros((S, S), bool)
    rc = np.zeros((S, S), bool)
    for x in (8, 24, 40, 56):
        d = np.hypot(wrapd(XX + 0.5, x), wrapd(YY + 0.5, 55))
        petal = (d < 5) & (np.cos(np.arctan2(wrapd(YY + 0.5, 55), wrapd(XX + 0.5, x)) * 8) > -0.2)
        ros |= petal
        rc |= d < 1.8
    c.paint(ros, "glaze_white2")
    c.paint(rc, "glaze_gold")
    c.shade[ros] = 0.7
    c.shade[rc] = 0.7
    c.shade += emboss(ros, 0.1, 0.12, 0.15)
    band = rect(0, 48, 64, 1) | rect(0, 62, 64, 1)
    c.paint(band, "glaze_gold")
    c.shade[band] = 0.6
    return c.render(dither=0.35, grain=0.2, seed=250601)


@tex("wall_roman", "Roman Masonry", "wall", "ancient medieval", "roman masonry net stone brick bands opus wall", "ancient")
def wall_roman():
    """Square tuff stones set diagonally in a net, laced with bands of thin red brick."""
    r = rng(250700)
    c = Canvas("mortar")
    u, v = (XX + YY) % 8, (XX - YY) % 8
    did = ((XX + YY) // 8) * 16 + ((XX - YY) % S) // 8
    face = (u > 0) & (v > 0)
    c.paint(face, "tuff")
    tone = r.normal(0, 0.06, int(did.max()) + 1)
    c.shade = np.where(face, 0.55 + tone[did], 0.4) + (fbm(8, 3, 250701) - 0.5) * 0.15
    c.shade[face & ((u == 1) | (v == 1))] += 0.08
    c.shade[face & ((u == 7) | (v == 7))] -= 0.1
    lace = (YY % 32 >= 24)
    bid, bf, ux, uy = brick_layout(16, 3, 1, 8, 0)
    c.paint(lace & bf, "roman_brick")
    c.paint(lace & ~bf, "mortar")
    c.shade[lace] = np.where(bf, 0.5 + r.normal(0, 0.06, int(bid.max()) + 1)[bid], 0.42)[lace]
    c.shade[lace & bf & (uy == 0)] += 0.08
    grime(c, 250702, 0.55, 0.25)
    return c.render(dither=0.45, grain=0.25, seed=250703)


@tex("wall_fresco", "Palace Fresco", "wall", "ancient fantasy", "fresco palace painted plaster spirals waves dolphins bronze age", "ancient")
def wall_fresco():
    """Bright palace fresco: blue sea with leaping fish above a red band of running spirals."""
    r = rng(250800)
    c = Canvas("fresco_ground")
    plaster_wall(c, 250801, 0.62, "fresco_ground")
    sea = YY < 40
    c.paint(sea, "fresco_blue")
    wave = np.sin(2 * np.pi * XX / 16 + YY * 0.0) * 1.5
    c.shade[sea] = (0.5 + ((YY + wave.astype(int)) % 8 < 2) * 0.15 - YY / 40 * 0.1)[sea]
    for fx, fy, f in ((14, 12, 1), (42, 26, -1), (52, 8, 1)):
        fish = Pen().poly([(fx - 8 * f, fy), (fx - 2 * f, fy - 3), (fx + 6 * f, fy - 1), (fx + 8 * f, fy + 1), (fx, fy + 3)]).poly(
            [(fx - 8 * f, fy), (fx - 11 * f, fy - 3), (fx - 11 * f, fy + 3)]).mask()
        c.paint(fish, "fresco_ochre")
        c.shade[fish] = 0.6
        c.shade[fish & (YY > fy)] = 0.85
        c.shade[(XX == fx + 4 * f) & (YY == fy - 1)] = 0.0
    band = (YY >= 44) & (YY < 56)
    c.paint(band, "fresco_red")
    c.shade[band] = 0.55
    sp = np.zeros((S, S), bool)
    for x in range(8, 64, 16):
        d = np.hypot(wrapd(XX + 0.5, x), wrapd(YY + 0.5, 50))
        a = np.arctan2(wrapd(YY + 0.5, 50), wrapd(XX + 0.5, x))
        sp |= (d < 5) & (np.abs(np.sin(d * 1.3 - a)) < 0.4)
    sp |= band & (np.abs(YY - 50 - np.sin(2 * np.pi * XX / 16) * 4) < 0.7)
    c.paint(sp, "fresco_ground")
    c.shade[sp] = 0.8
    for y0 in (42, 57):
        b = rect(0, y0, 64, 2)
        c.paint(b, "fresco_ochre")
        c.shade[b] = 0.55
    flake = (fbm(8, 3, 250802) + (white(250803) - 0.5) * 0.3 > 0.84)
    c.paint(flake, "fresco_ground")
    c.shade[flake] = 0.45
    return c.render(dither=0.35, grain=0.2, seed=250804)


@tex("wall_cyclopean", "Cyclopean Wall", "wall", "ancient fantasy medieval", "cyclopean huge boulders polygonal fitted stones citadel", "ancient")
def wall_cyclopean():
    """Huge unworked boulders fitted together, small stones packed into the gaps."""
    r = rng(250900)
    c = Canvas("mortar_dark")
    cid, d1, d2 = voronoi(2, 2, 250901, jitter=0.95, warp=6.0)
    e = d2 - d1
    face = e > 2.0
    c.paint(face, "boulder")
    h = np.where(face, np.sqrt(np.clip((e - 2) / 10, 0, 1)) + (fbm(5, 4, 250902) - 0.5) * 0.6, -0.4)
    tone = r.normal(0, 0.07, int(cid.max()) + 1)
    c.shade = np.where(face, 0.5 + tone[cid], 0.2) + h * 0.15 + relief(h, 2.5)
    gap = ~face
    cid2, a1, a2 = voronoi(16, 16, 250903, jitter=0.9)
    chink = gap & ((a2 - a1) > 0.8)
    c.paint(chink, "boulder")
    c.shade[chink] = (0.35 + rng(250904).normal(0, 0.06, int(cid2.max()) + 1)[cid2])[chink]
    lich = face & (fbm(10, 3, 250905) + (white(250906) - 0.5) * 0.3 > 0.78)
    c.paint(lich, "lichen")
    return c.render(dither=0.5, grain=0.3, seed=250907)


@tex("wall_indus", "Fired Brick (Old Town)", "wall", "ancient", "brick fired red thin old town bond indus city", "ancient")
def wall_indus():
    """Neat thin fired bricks in alternating courses of long and short faces."""
    r = rng(251000)
    c = Canvas("mortar_sand")
    yy = YY % 8
    course = YY // 4
    wide = course % 2 == 0
    bwid = np.where(wide, 16, 8)
    lx = (XX + np.where(wide, 0, 4)) % S
    bid = course * 16 + lx // bwid
    ux = lx % bwid
    uy = YY % 4
    face = (uy < 3) & (ux < bwid - 1)
    c.paint(face, "indus_brick")
    tone = r.normal(0, 0.06, int(bid.max()) + 1)
    c.shade = np.where(face, 0.5 + tone[bid], 0.5) + (fbm(8, 3, 251001) - 0.5) * 0.12
    c.shade[face & (uy == 0)] += 0.08
    c.shade[face & (uy == 2)] -= 0.08
    salt = np.clip(fbm(4, 3, 251002) - 0.55, 0, 1) * (YY > 36)
    c.shade += salt * 0.5 * face
    return c.render(dither=0.4, grain=0.25, seed=251004)


@tex("wall_wattle", "Wattle and Daub", "wall", "ancient medieval prehistoric", "wattle daub clay woven sticks hut timber", "ancient")
def wall_wattle():
    """Cracked clay daub between timber posts, the woven wattle showing where it has fallen away."""
    r = rng(251100)
    c = Canvas("daub")
    plain_noise(c, 251101, 0.58, 0.2, 0.1)
    c.shade += relief(fbm(8, 3, 251102), 1.5)
    weave_x = (XX % 8)
    over = ((YY // 4) + (XX // 8)) % 2 == 0
    stick = (YY % 4 < 3)
    hole = keep_big(blob_mask(251103, 0.22, 3, 4), 1) & ~rect(0, 0, 6, 64) & ~rect(32, 0, 6, 64)
    wt = hole & stick
    c.paint(hole, "wattle")
    c.shade[hole] = 0.12
    c.shade[wt] = (0.45 + np.where(over, 0.12, -0.08) + (YY % 4 == 0) * 0.1)[wt]
    c.shade[hole & (XX % 8 == 0)] = 0.35
    c.shade += emboss(~hole, 0.1, 0.1, 0.25, 2) * hole
    for x0 in (0, 32):
        post = rect(x0, 0, 6, 64)
        c.paint(post, "timber")
        c.shade[post] = (0.5 + (wood_grain(251104 + x0, XX, 10, 4.0) - 0.5) * 0.12 + (XX == x0) * 0.15 - (XX == x0 + 5) * 0.18)[post]
        c.shade += emboss(post, 0, 0, 0.2, 1) * ~post
    for x, y, a in ((14, 8, 1.3), (50, 28, 1.7), (20, 46, 0.4)):
        draw_crack(c, crack(r, x, y, 14, a, 0.4, 0.06), 0.25, 0.06)
    return c.render(dither=0.45, grain=0.25, seed=251105)


@tex("wall_japanese", "Castle Plaster and Timber", "wall", "medieval fantasy ancient", "japanese castle white plaster dark timber posts weatherboard", "ancient")
def wall_japanese():
    """White plaster between dark timber posts above a band of black weatherboard."""
    r = rng(251200)
    c = Canvas("jp_plaster")
    plaster_wall(c, 251201, 0.7, "jp_plaster")
    for x0 in (0, 32):
        p = rect(x0, 0, 5, 64)
        c.paint(p, "jp_timber")
        c.shade[p] = (0.5 + (XX == x0) * 0.15 - (XX == x0 + 4) * 0.15)[p]
        c.shade += emboss(p, 0, 0, 0.15, 1) * ~p
    beam = rect(0, 30, 64, 4)
    c.paint(beam, "jp_timber")
    c.shade[beam] = (0.5 + (YY == 30) * 0.15 - (YY == 33) * 0.15)[beam]
    wb = YY >= 44
    c.paint(wb, "jp_timber")
    c.shade[wb] = (0.4 + ((YY - 44) % 5 == 0) * 0.2 - ((YY - 44) % 5 == 4) * 0.12 + (wood_grain(251202, YY, 30, 6.0) - 0.5) * 0.1)[wb]
    c.shade += emboss(wb, 0, 0, 0.2, 2) * ~wb
    st = np.zeros((S, S))
    for x in r.integers(0, S, 6):
        streak(st, r, x, 34, r.integers(4, 9), width=1, strength=0.5, wander=0.1)
    c.shade -= st * 0.1
    return c.render(dither=0.35, grain=0.2, seed=251203)


@tex("wall_stave", "Stave Timber", "wall", "medieval fantasy ancient", "viking stave timber vertical planks carved interlace longhouse", "ancient")
def wall_stave():
    """Upright split staves, tarred dark, under a band of carved interlace."""
    r = rng(251300)
    c = Canvas("stave")
    pid, lx = XX // 8, XX % 8
    tone = r.normal(0, 0.06, 8)
    g = wood_grain(251301, XX, 22, 8.0)
    t = (lx + 0.5) / 8 * 2 - 1
    c.shade = 0.35 + tone[pid] + cyl(t) * 0.3 + (g - 0.5) * 0.15
    c.shade[lx == 7] = 0.08
    band = (YY >= 6) & (YY < 18)
    ly = YY - 6
    knotwork = (np.abs(np.sin(2 * np.pi * XX / 16) * 4 + 6 - ly) < 1.2) | (np.abs(-np.sin(2 * np.pi * XX / 16) * 4 + 6 - ly) < 1.2)
    c.paint(band, "stave")
    c.shade[band] = 0.3
    kw = band & knotwork
    c.shade[kw] = 0.62
    c.shade += emboss(kw, 0.12, 0.15, 0.15) * band
    c.shade[band & ((ly == 0) | (ly == 11))] = 0.5
    for y in (36, 54):
        peg = (lx == 3) & (YY == y)
        c.shade[peg] = 0.15
    return c.render(dither=0.45, grain=0.25, seed=251302)


@tex("wall_jungle_ruin", "Jungle Ruin", "wall", "ancient fantasy nature", "ruin jungle temple mossy carved stone vines overgrown", "ancient")
def wall_jungle_ruin():
    """Mossy temple blocks, a carved stepped-fret band half hidden by creeping vines."""
    r = rng(251400)
    c = Canvas("mortar_dark")
    bid, ux, uy, bw, bh, n = course_layout(r, [16, 16, 16, 16], [16, 20, 24, 28])
    face, ed = block_faces(ux, uy, bw, bh, 1)
    c.paint(face, "ruin_stone")
    fc = dress_stone(c, r, 251401, bid, n, face, ed, base=0.55, bevel=2.0, tone=0.07, rough=0.4, chip=0.9)
    band, m = frieze_band(c, 18, 10, "ruin_stone", lambda x, y: meander(x, y), 0.55)
    moss = (fbm(5, 4, 251402) + (0.5 - 0.5 * np.cos(2 * np.pi * YY / S)) * 0.25 > 0.62)
    c.paint(moss & (white(251403) < 0.85), "moss_bright")
    vm = np.zeros((S, S), bool)
    for x in (10, 44):
        pts = [(x + math.sin(k * 0.7) * 3, k * 4.0 - 4) for k in range(19)]
        vm |= Pen().line(pts, width=1).mask()
    c.paint(vm, "vine")
    c.shade[vm] = 0.55
    leaves(c, r, 26, ("jungle_leaf",), 1.8, 3.0, 0.5, mask=dilate(dilate(vm)))
    return c.render(dither=0.45, grain=0.3, seed=251404)


@tex("wall_carved", "Carved Relief", "wall", "ancient fantasy medieval", "carved relief frieze stone rosettes key pattern temple", "ancient")
def wall_carved():
    """A stone frieze carved in relief: a key-pattern band, rosettes and a row of figures."""
    r = rng(251500)
    c = Canvas("relief")
    plain_noise(c, 251501, 0.55, 0.12, 0.06)
    c.shade += relief(fbm(8, 3, 251502), 0.6)
    frieze_band(c, 2, 9, "relief", lambda x, y: meander(x, y), 0.6)
    fig = np.zeros((S, S), bool)
    for i, x in enumerate((8, 24, 40, 56)):
        cy = 38 if i % 2 == 0 else 18
        d = np.hypot(wrapd(XX + 0.5, x), wrapd(YY + 0.5, cy))
        a = np.arctan2(wrapd(YY + 0.5, cy), wrapd(XX + 0.5, x))
        up = (np.sin(a) < 0.15) if i % 2 == 0 else (np.sin(a) > -0.15)
        fig |= (d < 11) & (d > 2.5) & up & (np.cos(a * 9) > 0.1)
        fig |= d < 2.2
    fig &= (YY > 12) & (YY < 46)
    c.shade[fig] = 0.66
    c.shade += emboss(fig, 0.12, 0.2, 0.25, 2)
    for x in (16, 48):
        d = np.hypot(wrapd(XX + 0.5, x), wrapd(YY + 0.5, 54))
        ro = (d < 5) & (np.cos(np.arctan2(wrapd(YY + 0.5, 54), wrapd(XX + 0.5, x)) * 6) > 0)
        c.shade[ro] = 0.65
        c.shade += emboss(ro, 0.1, 0.15, 0.15)
    c.shade[(YY == 47)] -= 0.15
    c.shade[(YY == 48)] += 0.1
    grime(c, 251503, 0.55, 0.25)
    return c.render(dither=0.4, grain=0.25, seed=251504)


@tex("wall_bones", "Ossuary Wall", "wall", "horror medieval fantasy", "bones skulls ossuary catacomb stacked wall crypt", "ancient")
def wall_bones():
    """Long bones stacked end-on in rows, with a course of skulls between."""
    r = rng(251600)
    c = Canvas("crypt")
    c.shade = 0.15 + (fbm(4, 3, 251601) - 0.5) * 0.1
    ends = np.zeros((S, S), bool)
    for y0 in (0, 8, 40, 48, 56):
        for x in range(0, 64, 4):
            cx = x + 2 + r.uniform(-0.5, 0.5)
            cy = y0 + 4 + r.uniform(-0.6, 0.6)
            d = np.hypot(wrapd(XX + 0.5, cx), wrapd(YY + 0.5, cy) * 1.1)
            e = d < 2.1
            ends |= e
            c.paint(e, "bone")
            c.shade[e] = (0.6 + r.normal(0, 0.06) - (wrapd(XX + 0.5, cx) + wrapd(YY + 0.5, cy)) * 0.06)[e]
            c.shade[d < 0.8] -= 0.12
    for x in range(0, 64, 11):
        cx = x + 5.5
        sk = Pen().ellipse(cx - 5, 18, cx + 5, 30).poly([(cx - 3, 28), (cx + 3, 28), (cx + 2.5, 34), (cx - 2.5, 34)]).mask()
        c.paint(sk, "bone")
        c.shade[sk] = (0.62 - (YY - 18) * 0.008 - wrapd(XX + 0.5, cx) * 0.02)[sk]
        eyes = (Pen().ellipse(cx - 3.5, 23, cx - 0.8, 26.5).ellipse(cx + 0.8, 23, cx + 3.5, 26.5).mask()) & sk
        c.shade[eyes] = 0.05
        nose = (np.abs(XX + 0.5 - cx) < 0.8) & (YY >= 27) & (YY <= 28)
        c.shade[nose] = 0.1
        teeth = sk & (YY == 32) & ((XX % 2) == 0)
        c.shade[teeth] = 0.2
        c.shade += emboss(sk, 0.1, 0.1, 0.2) * ~sk
    return c.render(dither=0.4, grain=0.25, seed=251602)


@tex("wall_crypt", "Crypt Niches", "wall", "horror medieval ancient fantasy", "crypt niches tomb burial wall plaques catacomb", "ancient")
def wall_crypt():
    """Plastered stone with rows of burial niches, some sealed with inscribed slabs."""
    r = rng(251700)
    c = Canvas("crypt")
    plain_noise(c, 251701, 0.5, 0.2, 0.08)
    c.shade += relief(fbm(8, 3, 251702), 1.0)
    k = 0
    for y0 in (4, 36):
        for x0 in (4, 36):
            n = rect(x0, y0, 24, 12)
            if k in (1, 2):
                c.paint(n, "limestone")
                c.shade[n] = (0.6 + (fbm(8, 2, 251703 + k) - 0.5) * 0.15)[n]
                ins = rect(x0 + 4, y0 + 4, 16, 1) | rect(x0 + 6, y0 + 7, 12, 1)
                c.shade[ins & (white(251705) < 0.7)] -= 0.25
                c.shade += emboss(n, 0.1, 0.1, 0.0)
            else:
                c.shade[n] = (0.08 + (YY - y0) * 0.01)[n]
                c.shade[n & (YY == y0 + 11)] = 0.25
                if k == 0:
                    sk = Pen().ellipse(x0 + 6, y0 + 6, x0 + 11, y0 + 11).mask()
                    c.paint(sk, "bone")
                    c.shade[sk] = 0.45
                    bn = rect(x0 + 12, y0 + 9, 9, 2)
                    c.paint(bn, "bone")
                    c.shade[bn] = 0.4
            c.shade += emboss(~n, 0.0, 0.0, 0.0) + np.where(shift(n, 1, 1) & ~n, -0.12, 0) + np.where(shift(n, -1, -1) & ~n, 0.08, 0)
            k += 1
    for y in (20, 52):
        lip = rect(0, y, 64, 3)
        c.shade[lip] += 0.12
        c.shade[rect(0, y + 3, 64, 1)] -= 0.15
    grime(c, 251706, 0.5, 0.3)
    return c.render(dither=0.45, grain=0.3, seed=251707)


@tex("wall_tapestry", "Tapestry", "wall", "medieval fantasy", "tapestry cloth woven banner heraldry hanging red gold", "ancient")
def wall_tapestry():
    """A woven wall hanging: red field, gold border and a diaper of lilies."""
    r = rng(251800)
    c = Canvas("tapestry_red")
    weave = ((XX % 2) ^ (YY % 2)).astype(float)
    fold = np.sin(2 * np.pi * XX / 16) * 0.1
    c.shade = 0.5 + weave * 0.04 + fold + (fbm(6, 3, 251801) - 0.5) * 0.08
    lattice = (np.abs(((XX + YY) % 16) - 8) < 0.6) | (np.abs(((XX - YY) % 16) - 8) < 0.6)
    c.paint(lattice, "tapestry_gold")
    c.shade[lattice] = (0.6 + fold)[lattice]
    lil = Pen()
    for x in range(0, 64, 16):
        for y in range(0, 64, 16):
            lil.poly([(x, y - 3), (x + 1.5, y), (x, y + 3), (x - 1.5, y)]).line([(x - 3, y + 1), (x - 1, y + 2)]).line([(x + 3, y + 1), (x + 1, y + 2)])
    lm = lil.mask()
    c.paint(lm, "tapestry_gold")
    c.shade[lm] = (0.7 + fold)[lm]
    bd = (YY % 32 >= 28) & (YY % 32 < 31)
    c.paint(bd, "tapestry_blue")
    c.shade[bd] = (0.5 + fold + ((XX + YY) % 4 == 0) * 0.2)[bd]
    wear = fbm(8, 3, 251802) > 0.75
    c.shade[wear] -= 0.08
    return c.render(dither=0.35, grain=0.2, seed=251803)


@tex("wall_leather", "Studded Leather", "wall", "fantasy medieval horror", "leather studded panels padded brown rivets", "ancient")
def wall_leather():
    """Buttoned brown leather panels, worn pale at the edges, brass studs on the seams."""
    r = rng(251900)
    c = Canvas("leather")
    lx, ly = XX % 16, YY % 16
    pid = (YY // 16) * 4 + XX // 16
    tone = r.normal(0, 0.05, 16)
    t = np.maximum(np.abs(lx - 7.5), np.abs(ly - 7.5)) / 8
    c.shade = 0.5 + tone[pid] + (1 - t) * 0.12 - np.clip(wrapd(lx, 7.5) + wrapd(ly, 7.5), -8, 8) * 0.01
    c.shade += (fbm(16, 2, 251901) - 0.5) * 0.1
    seam = (lx == 15) | (ly == 15)
    c.shade[seam] = 0.12
    wear = (t > 0.8) & (white(251902) < 0.5)
    c.shade[wear] += 0.12
    st = ((lx == 15) & (ly == 15)) | ((lx == 7) & (ly == 15)) | ((lx == 15) & (ly == 7))
    c.paint(dilate(st), "brass")
    c.shade[dilate(st)] = 0.55
    c.shade[st] = 0.95
    return c.render(dither=0.35, grain=0.2, seed=251903)


@tex("wall_ornate", "Wrought Iron Screen", "wall", "medieval fantasy horror", "ornamental iron wrought scroll grille metal decorative", "ancient")
def wall_ornate():
    """Black wrought-iron scrollwork in a frame, set against dark stone."""
    r = rng(252000)
    c = Canvas("castle")
    plain_noise(c, 252001, 0.62, 0.15, 0.06)
    pen = Pen()
    for cx in (16, 48):
        for cy in (16, 48):
            for sy in (-1, 1):
                pts = [(cx, cy + sy * 14)]
                for k in range(28):
                    a = k * 0.3
                    rr = 10 - k * 0.27
                    pts.append((cx - sy * rr * math.sin(a), cy + sy * (rr * math.cos(a) + 1)))
                pen.line(pts, width=1)
    pen.line([(0, 0), (64, 0)], width=3).line([(0, 32), (64, 32)], width=2).line([(0, 0), (0, 64)], width=3).line([(32, 0), (32, 64)], width=2)
    m = pen.mask()
    c.paint(m, "wrought")
    c.shade[m] = 0.3
    c.shade[m & ~shift(m, 1, 1)] = 0.75
    c.shade += emboss(m, 0, 0, 0.3, 2) * ~m
    for cx in (32,):
        for cy in (32,):
            k = disc(cx, cy, 3)
            c.paint(k, "brass")
            c.shade[k] = 0.6
    return c.render(dither=0.35, grain=0.2, seed=252002)


@tex("wall_rune", "Rune Stone", "wall", "fantasy medieval horror", "runes glowing magic stone carved sigils arcane", "ancient")
def wall_rune():
    """Dark dressed stone cut with runes that glow a cold cyan."""
    r = rng(252100)
    c = Canvas("mortar_dark")
    bid, ux, uy, bw, bh, n = course_layout(r, [16, 16, 16, 16], [16, 24, 32])
    face, ed = block_faces(ux, uy, bw, bh, 1)
    c.paint(face, "rune_stone")
    dress_stone(c, r, 252101, bid, n, face, ed, base=0.5, bevel=2.0, tone=0.06, rough=0.3, chip=0.5)
    pen = Pen()
    for y0 in (20, 36):
        for i in range(7):
            x = 3 + i * 9
            k = int(r.integers(0, 5))
            pts = [(x, y0), (x, y0 + 8)]
            pen.line(pts)
            if k == 0:
                pen.line([(x, y0 + 1), (x + 3, y0 + 3)])
            elif k == 1:
                pen.line([(x, y0 + 1), (x + 3, y0 + 3), (x, y0 + 5)])
            elif k == 2:
                pen.line([(x, y0 + 4), (x + 3, y0 + 1)]).line([(x, y0 + 4), (x + 3, y0 + 7)])
            elif k == 3:
                pen.line([(x + 3, y0), (x + 3, y0 + 8)]).line([(x, y0 + 2), (x + 3, y0 + 6)])
            else:
                pen.line([(x, y0 + 2), (x + 3, y0 + 4), (x, y0 + 6)]).line([(x + 3, y0 + 4), (x + 3, y0 + 8)])
    m = pen.mask()
    c.paint(m, "rune_glow")
    c.shade[m] = 0.85
    halo = dilate(m) & ~m
    c.shade[halo] += 0.15
    return c.render(dither=0.35, grain=0.25, seed=252102)


@tex("floor_cobble", "Cobblestones", "floor", "medieval urban fantasy ancient", "cobblestones street round stones old town", "ancient")
def floor_cobble():
    """Rounded cobbles set in rows, worn shiny on top, dirt in the joints."""
    r = rng(252200)
    c = Canvas("dirt")
    c.shade = 0.3 + (fbm(8, 3, 252201) - 0.5) * 0.2
    cid, d1, d2 = voronoi(8, 8, 252202, jitter=0.55, warp=1.5)
    e = d2 - d1
    face = e > 1.3
    c.paint(face, "cobble")
    h = np.sqrt(np.clip((e - 1.3) / 3.5, 0, 1))
    tone = r.normal(0, 0.07, int(cid.max()) + 1)
    c.shade[face] = (0.45 + tone[cid] + h * 0.2)[face]
    c.shade += relief(np.where(face, h, -0.2), 1.6)
    c.shade[face & (h > 0.8) & (white(252203) < 0.3)] += 0.1
    return c.render(dither=0.45, grain=0.25, seed=252204)


def herringbone(W, L):
    """Herringbone of W x L blocks (both dividing 64): block id, position along
    and across each block, and whether it lies across (horizontal)."""
    bid = np.full((S, S), -1, int)
    along = np.zeros((S, S), int)
    across = np.zeros((S, S), int)
    horiz = np.zeros((S, S), bool)
    n = 0
    for a in range(S // W):
        for b in range(S // L):
            x0, y0 = a * W + b * L, a * W - b * L
            for hz, (bx, by, w, h) in ((True, (x0, y0, L, W)), (False, (x0 - W, y0, W, L))):
                ys = (np.arange(by, by + h) % S)[:, None]
                xs = (np.arange(bx, bx + w) % S)[None, :]
                bid[ys, xs] = n
                horiz[ys, xs] = hz
                if hz:
                    along[ys, xs] = np.arange(w)[None, :]
                    across[ys, xs] = np.arange(h)[:, None]
                else:
                    along[ys, xs] = np.arange(h)[:, None]
                    across[ys, xs] = np.arange(w)[None, :]
                n += 1
    assert (bid >= 0).all()
    return bid, along, across, horiz


@tex("floor_brick_paving", "Brick Paving", "floor", "urban medieval ancient", "brick paving herringbone path red street", "ancient")
def floor_brick_paving():
    """Red paving bricks laid herringbone, sand-filled joints, a few worn dark."""
    r = rng(252300)
    c = Canvas("mortar_sand")
    bid, al, ac, hz = herringbone(4, 8)
    face = (al < 7) & (ac < 3)
    c.paint(face, "pave_brick")
    tone = r.normal(0, 0.07, int(bid.max()) + 1)
    c.shade = np.where(face, 0.5 + tone[bid], 0.4)
    c.shade[face & (ac == 0)] += 0.07
    c.shade[face & (ac == 2)] -= 0.07
    grime(c, 252301, 0.55, 0.3)
    return c.render(dither=0.4, grain=0.25, seed=252302)


@tex("floor_mosaic", "Mosaic Floor", "floor", "ancient urban fantasy", "mosaic tesserae tiles pattern geometric floor", "ancient")
def floor_mosaic():
    """Small square tesserae in a pattern of interlocking squares and diamonds."""
    r = rng(252400)
    c = Canvas("tessera_w")
    tx, ty = XX // 2, YY // 2
    tid = ty * 32 + tx
    face = (XX % 2 == 0) | (YY % 2 == 0)
    gx, gy = (tx % 16) - 7.5, (ty % 16) - 7.5
    diamond = (np.abs(gx) + np.abs(gy)) < 7
    ring = (np.maximum(np.abs(gx), np.abs(gy)) > 6.5)
    core = (np.abs(gx) + np.abs(gy)) < 3
    c.paint(diamond, "tessera_r")
    c.paint(ring, "tessera_k")
    c.paint(core, "tessera_o")
    c.paint(diamond & ~core & ((np.abs(gx) + np.abs(gy)) > 5), "tessera_b")
    tone = r.normal(0, 0.08, 32 * 32)
    c.shade = 0.55 + tone[tid] + (fbm(4, 3, 252401) - 0.5) * 0.1
    c.shade[(XX % 2 == 1) & (YY % 2 == 1)] = 0.2
    c.shade[(XX % 2 == 1) ^ (YY % 2 == 1)] -= 0.08
    grime(c, 252402, 0.6, 0.25)
    return c.render(dither=0.3, grain=0.2, seed=252403)


@tex("floor_mosaic_roman", "Ancient Mosaic", "floor", "ancient fantasy medieval", "ancient mosaic black white tesserae guilloche border floor villa", "ancient")
def floor_mosaic_roman():
    """Black and white tesserae with a twisted-rope border and a dark star in the centre, worn and missing in places."""
    r = rng(252500)
    c = Canvas("tessera_w")
    tx, ty = XX // 2, YY // 2
    tid = ty * 32 + tx
    gx, gy = tx - 15.5, ty - 15.5
    border = (np.maximum(np.abs(gx), np.abs(gy)) > 12) & (np.maximum(np.abs(gx), np.abs(gy)) < 15.5)
    bp = np.where(np.abs(gx) > np.abs(gy), ty, tx)
    rope = border & (np.sin(bp * 1.2 + np.where(np.abs(gx) > np.abs(gy), np.abs(gx), np.abs(gy)) * 2.0) > 0.0)
    c.paint(border & ~rope, "tessera_k")
    c.paint(rope, "tessera_r")
    ang = np.arctan2(gy, gx)
    rad = np.hypot(gx, gy)
    star = rad < 5 + 3 * np.cos(ang * 8)
    c.paint(star & (rad < 9), "tessera_k")
    c.paint((rad < 2.5), "tessera_o")
    tone = r.normal(0, 0.08, 32 * 32)
    c.shade = 0.55 + tone[tid]
    c.shade[(XX % 2 == 1) & (YY % 2 == 1)] = 0.2
    c.shade[(XX % 2 == 1) ^ (YY % 2 == 1)] -= 0.08
    lost = keep_big(blob_mask(252501, 0.06, 4, 3), 0)
    c.paint(lost, "mortar_sand")
    c.shade[lost] = (0.35 + white(252502)[lost] * 0.2)
    c.shade += emboss(~lost, 0.0, 0.0, 0.15) * lost
    grime(c, 252503, 0.55, 0.3)
    return c.render(dither=0.3, grain=0.2, seed=252504)


@tex("floor_parquet", "Parquet", "floor", "urban classic", "parquet wood floor herringbone blocks polished", "ancient")
def floor_parquet():
    """Polished oak blocks laid herringbone, alternating grain, a soft sheen."""
    r = rng(252600)
    c = Canvas("parquet")
    bid, al, ac, hz = herringbone(4, 16)
    tone = r.normal(0, 0.07, int(bid.max()) + 1)
    grain = np.where(hz, wood_grain(252601, YY, 32, 6.0), wood_grain(252602, XX, 32, 6.0))
    c.shade = 0.5 + tone[bid] + (grain - 0.5) * 0.12 + np.where(hz, 0.04, -0.04)
    c.shade[(al == 15) | (ac == 3)] = 0.2
    c.shade += np.clip(1 - np.abs(wrapd(XX + YY, 20)) / 10, 0, 1) * 0.06
    return c.render(dither=0.35, grain=0.2, seed=252603)


@tex("floor_carpet", "Patterned Carpet", "floor", "urban classic horror", "carpet patterned red gold hotel palace floor", "ancient")
def floor_carpet():
    """Deep red carpet with a repeating gold and navy medallion pattern."""
    r = rng(252700)
    c = Canvas("carpet_red")
    c.shade = 0.5 + (white(252701) - 0.5) * 0.15 + (fbm(8, 2, 252702) - 0.5) * 0.06
    gx, gy = (XX % 32) - 15.5, (YY % 32) - 15.5
    d = np.abs(gx) + np.abs(gy)
    med = (d > 9) & (d < 12)
    inner = d < 5
    corner = np.hypot(np.minimum(XX % 32, 32 - XX % 32), np.minimum(YY % 32, 32 - YY % 32)) < 4
    c.paint(med, "carpet_gold")
    c.paint(inner | corner, "carpet_navy")
    c.paint((d < 2), "carpet_gold")
    c.shade[med | inner | corner] = (0.55 + (white(252703) - 0.5) * 0.2)[med | inner | corner]
    dots = ((XX % 8 == 4) & (YY % 8 == 0)) & ~(med | inner | corner)
    c.paint(dots, "carpet_gold")
    c.shade[dots] = 0.5
    return c.render(dither=0.3, grain=0.3, seed=252704)


@tex("floor_carpet_damaged", "Ruined Carpet", "floor", "horror urban postapoc", "carpet damaged stained torn worn dirty floor abandoned", "ancient")
def floor_carpet_damaged():
    """Worn-out carpet: threadbare tracks, water stains, a torn hole onto boards."""
    r = rng(252800)
    c = Canvas("carpet_worn")
    c.shade = 0.5 + (white(252801) - 0.5) * 0.15 + (fbm(8, 2, 252802) - 0.5) * 0.08
    stripe = (np.abs(((XX + 4) % 16) - 8) < 1)
    c.shade[stripe] += 0.1
    track = np.abs(wrapd(XX + 0.5 + (fbm(2, 3, 252803) - 0.5) * 8, 32)) < 6
    c.shade[track] += 0.08
    for cx, cy, rad in ((14, 46, 9), (50, 14, 6)):
        st = ragged(r, cx, cy, rad, rad * 0.8, 18, 0.35)
        c.shade[st] -= 0.12
        c.shade[tide_ring(st)] -= 0.12
    hole = ragged(r, 44, 44, 7, 5, 16, 0.45)
    c.paint(hole, "oak_dark")
    c.shade[hole] = (0.35 + (YY % 8 == 0) * -0.2 + (wood_grain(252804, YY, 20, 6.0) - 0.5) * 0.1)[hole]
    fr = dilate(hole) & ~hole
    c.paint(fr, "carpet_worn")
    c.shade[fr] = 0.7
    c.shade += emboss(~hole, 0, 0, 0.2) * hole
    grime(c, 252805, 0.5, 0.3)
    return c.render(dither=0.35, grain=0.3, seed=252806)


@tex("floor_temple", "Temple Floor", "floor", "ancient fantasy medieval", "temple floor polished slabs inlay sun pattern sacred", "ancient")
def floor_temple():
    """Big polished pale slabs with a dark inlaid sun-and-ray pattern at the joints."""
    r = rng(252900)
    c = Canvas("temple_floor")
    tid, ux, uy = grid_layout(32, 32)
    face = (ux > 0) & (uy > 0)
    tone = r.normal(0, 0.04, int(tid.max()) + 1)
    c.shade = np.where(face, 0.6 + tone[tid] + (fbm(6, 3, 252901) - 0.5) * 0.1, 0.25)
    c.shade += np.clip(1 - np.abs(wrapd(XX + YY, 24)) / 12, 0, 1) * 0.05
    d = np.hypot(wrapd(XX + 0.5, 0), wrapd(YY + 0.5, 0))
    a = np.arctan2(wrapd(YY + 0.5, 0), wrapd(XX + 0.5, 0))
    sun = (d < 5) | ((d < 12) & (np.cos(a * 8) > 0.85))
    ring = (d > 7) & (d < 8.2)
    c.paint(sun | ring, "temple_inlay")
    c.shade[sun | ring] = 0.55
    cross = ((np.abs(wrapd(XX + 0.5, 16)) < 1) | (np.abs(wrapd(YY + 0.5, 16)) < 1)) & (np.hypot(wrapd(XX + 0.5, 16), wrapd(YY + 0.5, 16)) < 4)
    c.paint(cross, "temple_inlay")
    c.shade[cross] = 0.5
    return c.render(dither=0.35, grain=0.2, seed=252902)


@tex("floor_dungeon", "Dungeon Floor", "floor", "medieval fantasy horror", "dungeon floor wet flagstones straw dark grime", "ancient")
def floor_dungeon():
    """Uneven wet flagstones, black in the joints, old straw and a dark stain."""
    r = rng(253000)
    c = Canvas("mortar_dark")
    cid, d1, d2 = voronoi(4, 4, 253001, jitter=0.7, warp=2.0)
    e = d2 - d1
    face = e > 1.2
    c.paint(face, "dungeon")
    h = np.sqrt(np.clip((e - 1.2) / 4, 0, 1)) + (fbm(8, 3, 253002) - 0.5) * 0.4
    tone = r.normal(0, 0.07, int(cid.max()) + 1)
    c.shade = np.where(face, 0.48 + tone[cid], 0.12) + relief(np.where(face, h, -0.3), 1.6)
    wet = fbm(4, 3, 253003) > 0.58
    c.shade[wet & face] -= 0.08
    c.shade[wet & face & (white(253004) < 0.03)] += 0.35
    for _ in range(60):
        x0, y0 = r.uniform(0, S, 2)
        if fbm(3, 3, 253005)[int(y0), int(x0)] < 0.5:
            continue
        a = r.uniform(0, math.pi)
        ys, xs = line_pts(x0, y0, x0 + math.cos(a) * 5, y0 + math.sin(a) * 5)
        c.mat[ys, xs] = mat(c, "straw")
        c.shade[ys, xs] = r.uniform(0.3, 0.6)
    return c.render(dither=0.45, grain=0.3, seed=253006)


@tex("floor_rushes", "Strewn Rushes", "floor", "medieval ancient fantasy", "rushes straw floor hall boards medieval strewn", "ancient")
def floor_rushes():
    """Dried rushes and herbs strewn thick over old floorboards."""
    r = rng(253100)
    c = Canvas("oak_dark")
    g = wood_grain(253101, YY, 24, 6.0)
    c.shade = 0.35 + (g - 0.5) * 0.1
    c.shade[YY % 8 == 7] = 0.1
    m = mat(c, "rushes")
    for _ in range(260):
        x0, y0 = r.uniform(0, S, 2)
        a = r.normal(0.3, 0.5)
        L = r.uniform(5, 12)
        ys, xs = line_pts(x0, y0, x0 + math.cos(a) * L, y0 + math.sin(a) * L)
        c.mat[ys, xs] = m
        c.shade[ys, xs] = r.uniform(0.35, 0.85)
    leaves(c, r, 10, ("leaf_green", "leaf_brown"), 1.5, 2.5)
    return c.render(dither=0.35, grain=0.2, seed=253102)


@tex("floor_reed_mat", "Reed Matting", "floor", "ancient fantasy prehistoric", "reed mat woven floor straw tatami hut", "ancient")
def floor_reed_mat():
    """Woven reed mats in a basket pattern, edged with dark binding."""
    r = rng(253200)
    c = Canvas("reed_mat")
    bx, by = XX // 8, YY // 8
    vert = (bx + by) % 2 == 0
    stripe = np.where(vert, (XX // 2) % 2, (YY // 2) % 2)
    c.shade = 0.55 + np.where(stripe == 0, 0.14, -0.1) + (fbm(8, 3, 253201) - 0.5) * 0.1
    c.shade[(XX % 8 == 0) | (YY % 8 == 0)] -= 0.1
    edge = (YY % 32 >= 30)
    c.paint(edge, "oak_dark")
    c.shade[edge] = (0.4 + (XX % 4 == 0) * 0.1)[edge]
    grime(c, 253202, 0.55, 0.25)
    return c.render(dither=0.35, grain=0.2, seed=253203)


@tex("ceil_vault", "Stone Vault", "ceiling", "medieval fantasy ancient horror", "vault stone ceiling barrel arch courses crypt", "ancient")
def ceil_vault():
    """A barrel vault seen from below: courses of stone curving away into shadow."""
    r = rng(253300)
    c = Canvas("mortar_dark")
    bid, ux, uy, bw, bh, n = course_layout(r, [8] * 8, [12, 16, 20])
    face, ed = block_faces(ux, uy, bw, bh, 1)
    c.paint(face, "vault")
    dress_stone(c, r, 253301, bid, n, face, ed, base=0.5, bevel=1.5, tone=0.06, rough=0.3, chip=0.5)
    curve = np.cos(2 * np.pi * (YY + 0.5) / S)
    c.shade += curve * 0.1
    grime(c, 253302, 0.55, 0.25)
    return c.render(dither=0.45, grain=0.3, seed=253303)


@tex("ceil_cathedral", "Ribbed Vault", "ceiling", "medieval fantasy horror", "cathedral ceiling ribbed vault stars blue gothic boss", "ancient")
def ceil_cathedral():
    """Stone ribs crossing to a carved boss, painted blue between them and scattered with gold stars."""
    r = rng(253400)
    c = Canvas("vault_blue")
    c.shade = 0.5 + (fbm(4, 3, 253401) - 0.5) * 0.15
    pen = Pen()
    for st in ((5, 5), (5, 5)):
        pass
    for x in (5, 10, 15, 20, 26, 31, 36, 41, 47, 52, 57, 62):
        for y in (5, 13, 21, 29, 37, 45, 53, 61):
            if (x * 7 + y * 3) % 5 < 2:
                pen.poly(star_pts(x + (y % 3), y, 1.8, 0.4))
    stars = pen.mask()
    c.paint(stars, "star_gold")
    c.shade[stars] = 0.8
    rib = Pen().line([(0, 0), (64, 64)], width=3).line([(64, 0), (0, 64)], width=3).line([(32, 0), (32, 64)], width=3).line([(0, 32), (64, 32)], width=3).mask()
    c.paint(rib, "vault_rib")
    c.shade[rib] = 0.55
    c.shade[rib & ~shift(rib, 1, 0)] += 0.2
    c.shade[rib & ~shift(rib, -1, 0)] -= 0.2
    c.shade += emboss(rib, 0, 0, 0.2, 2) * ~rib
    for bx, by in ((0, 0), (32, 32)):
        b = disc(bx, by, 4)
        c.paint(b, "glaze_gold")
        c.shade[b] = (0.6 + (np.hypot(wrapd(XX, bx), wrapd(YY, by)) < 2) * 0.2)[b]
        c.shade += emboss(b, 0.1, 0.15, 0.25)
    return c.render(dither=0.35, grain=0.2, seed=253402)


@tex("ceil_temple", "Star Ceiling", "ceiling", "ancient fantasy", "temple ceiling blue stars gold tomb painted night", "ancient")
def ceil_temple():
    """A tomb ceiling painted night blue, crowded with yellow five-pointed stars in rows."""
    r = rng(253500)
    c = Canvas("paint_egblue")
    c.shade = 0.35 + (fbm(4, 3, 253501) - 0.5) * 0.12
    pen = Pen()
    for y in range(4, 64, 8):
        for x in range(4, 64, 8):
            pen.poly(star_pts(x + (y // 8 % 2) * 4, y, 2.8, 0.4))
    st = pen.mask()
    c.paint(st, "star_gold")
    c.shade[st] = 0.65
    band = (YY % 32 >= 30)
    c.paint(band, "paint_egred")
    c.shade[band] = 0.5
    flake = (fbm(8, 3, 253502) + (white(253503) - 0.5) * 0.3 > 0.84)
    c.paint(flake, "egypt_stone")
    c.shade[flake] = 0.5
    return c.render(dither=0.3, grain=0.2, seed=253504)


@tex("ceil_coffered", "Coffered Ceiling", "ceiling", "ancient medieval urban fantasy", "coffered ceiling sunken panels rosettes palace", "ancient")
def ceil_coffered():
    """Deep square coffers stepped back in two rings, a rosette in each."""
    r = rng(253600)
    c = Canvas("coffer")
    lx, ly = XX % 32, YY % 32
    t = np.maximum(np.abs(lx - 15.5), np.abs(ly - 15.5))
    c.shade = 0.6 + (fbm(8, 3, 253601) - 0.5) * 0.1
    step1 = t < 12
    step2 = t < 8
    c.shade[step1] -= 0.1
    c.shade[step2] -= 0.1
    for k, m in ((12, step1), (8, step2)):
        edge = m & (t > k - 1)
        top = edge & ((ly < 16) & (np.abs(lx - 15.5) <= np.abs(ly - 15.5)))
        left = edge & ((lx < 16) & (np.abs(lx - 15.5) > np.abs(ly - 15.5)))
        c.shade[top | left] -= 0.12
        c.shade[edge & ~top & ~left] += 0.1
    d = np.hypot(lx - 15.5, ly - 15.5)
    ros = (d < 4) & (np.cos(np.arctan2(ly - 15.5, lx - 15.5) * 6) > -0.1)
    c.paint(ros, "glaze_gold")
    c.shade[ros] = 0.6
    c.shade += emboss(ros, 0.12, 0.12, 0.15)
    grime(c, 253602, 0.55, 0.2)
    return c.render(dither=0.35, grain=0.2, seed=253603)


@tex("ceil_collapsed", "Collapsed Ceiling", "ceiling", "postapoc horror urban military", "ceiling collapsed broken slab rebar hole debris", "ancient")
def ceil_collapsed():
    """A concrete ceiling broken through: a ragged black hole, bent rebar and hanging slabs."""
    r = rng(253700)
    c = Canvas("concrete")
    plain_noise(c, 253701, 0.5, 0.2, 0.08)
    hole = ragged(r, 34, 30, 16, 12, 22, 0.4)
    slab = ragged(r, 22, 26, 7, 5, 10, 0.3) & hole
    c.shade[hole] = 0.04
    c.paint(hole, "void")
    c.paint(slab, "concrete")
    c.shade[slab] = 0.35
    c.shade += emboss(slab, 0.1, 0.1, 0.2, 2) * ~slab
    lip = dilate(dilate(hole)) & ~hole
    c.shade[lip] -= 0.1
    c.shade[dilate(hole) & ~hole] = 0.6
    rb = np.zeros((S, S), bool)
    for x, y, a in ((20, 18, 0.9), (44, 20, 2.0), (48, 40, 2.6), (24, 42, -0.6), (34, 16, 1.5)):
        pts = [(x + math.cos(a) * k * 2 + math.sin(k) * 0.5, y + math.sin(a) * k * 2) for k in range(5)]
        rb |= Pen().line(pts, width=1).mask()
    c.paint(rb, "rebar")
    c.shade[rb] = 0.55
    for x, y, a in ((6, 6, 0.6), (58, 54, 3.8)):
        draw_crack(c, crack(r, x, y, 20, a, 0.4, 0.08), 0.3, 0.06)
    st = np.zeros((S, S))
    for x in r.integers(0, S, 5):
        streak(st, r, x, 0, r.integers(10, 30), width=2, strength=0.6, wander=0.1)
    c.shade -= st * 0.1 * ~hole
    return c.render(dither=0.45, grain=0.3, seed=253702)


# ---------------------------------------------------------------------------
# Industrial, military, sci-fi, medical and horror materials; modern rooms
# ---------------------------------------------------------------------------

PAL.update({
    "ind_panel":    ramp("1a2026 26303a 34404c 44525e 566674 6a7a88", 7),
    "partition":    ramp("2a3038 3a424c 4c5662 5e6a76 707c88", 6),
    "alu_trim":     ramp("5a5e62 7c8084 a0a4a8 c4c8cc", 4),
    "fungus":       ramp("3a2a1a 5a4430 7a6044 9a7e5a b49a74 cab48e", 7),
    "fungus_glow":  ramp("1a4a3a 2a7a5a 4aaa7a 8ae0a8 c8fad8", 5),
    "mycel":        ramp("8a8478 aaa496 cac4b4", 3),
    "flesh":        ramp("2a0608 46100e 641a16 822a20 9c3e2e b45a46 c87a62", 8),
    "flesh_vein":   ramp("1a0a1e 2e1236 461c4e 5e2866", 4),
    "camo_sand":    ramp("6a5a3a 8a7850 a89668 c0b080", 5),
    "camo_khaki":   ramp("4a4028 665a38 82744a", 4),
    "camo_choc":    ramp("2e2016 44301e 5a4028", 4),
    "camo_grey":    ramp("3a3e42 52575c 6c7176 878c90", 5),
    "camo_dkgrey":  ramp("1e2124 2c3034 3c4044", 4),
    "army_canvas":  ramp("22281a 323a24 444e30 56603c 6a744a", 6),
    "armor":        ramp("1e2220 2c302c 3c4240 4e5452 626866 787e7c", 7),
    "composite":    ramp("4a5056 6a7078 8a9098 a8aeb6 c4c9d0 dde1e6", 7),
    "energy":       ramp("061826 0a2e4a 1050780 2a80b0 60c0e8 b0f0ff".replace("1050780", "105078"), 6),
    "holo":         ramp("041418 082a30 0e4650 18707a 38a8b0 88e8ee", 6),
    "lab_white":    ramp("6a7074 8a9094 aab0b4 c6ccd0 dee2e4", 6),
    "contam":       ramp("101a08 1e300e 304a16 466620 62842e", 5),
    "corrupt":      ramp("1a0a24 2e1240 481e60 663080 8a4ca4 b478d0", 6),
    "ward_green":   ramp("3e5244 526a5a 688270 809a88 98b2a0", 6),
    "ward_cream":   ramp("8a8470 a6a08a c0baa2 d6d0b8", 5),
    "locker":       ramp("1e2a38 2a3a4c 384c60 466076 587490", 6),
    "rack_orange":  ramp("5a2a08 8a4210 b45a1a d47a2a", 4),
    "rack_blue":    ramp("0e2244 18346a 244a8a 3462aa", 4),
    "cardboard":    ramp("4a3418 664a24 826032 9c7a44 b49458", 6),
    "goods_a":      ramp("6a1010 a01c1c d43a2a", 3),
    "goods_b":      ramp("10406a 1c64a0 3a8ad4", 3),
    "goods_c":      ramp("6a5a0a a08a18 d4bc3a", 3),
    "goods_d":      ramp("1a5a24 2a8a3a 4ab85a", 3),
    "book_a":       ramp("3a0e0a 5a1a12 7a2a1e", 3),
    "book_b":       ramp("0e1e3a 1a2e5a 2a427a", 3),
    "book_c":       ramp("1a3a1a 2a5a2a 3a7a3a", 3),
    "book_d":       ramp("4a3a10 6a5418 8a7024", 3),
    "chalk":        ramp("142218 1c3022 264030 30503c", 4),
    "chalk_line":   ramp("8a9a8e b0beb4 d6e0d8", 3),
    "steel_plate":  ramp("22262a 32373c 444a50 585e64 6c7278 80868c", 7),
    "bunker_floor": ramp("2a2e26 3a4034 4c5444 5e6654 70786a", 6),
    "hangar_floor": ramp("4a4c4e 5e6062 727476 86888a 9a9c9e aeb0b2", 7),
    "office_carpet": ramp("1e2430 2a3240 364050 445060", 5),
    "asphalt":      ramp("16171a 1e2024 282a2e 32353a 3e4146 4a4d52", 6),
    "paint_white":  ramp("8a8c8a aeb0ae d0d2d0 e4e6e4", 4),
    "slab":         ramp("4a4844 625f5a 7a7670 928d86 a8a39a", 6),
    "tactile":      ramp("6a5208 9a7a10 c8a01e e4c03a", 4),
    "ceil_white2":   ramp("7a7e80 9a9ea0 b8bcbe d0d4d6 e2e6e8", 6),
    "cryo_ice":     ramp("4a6a80 6a8ea4 8eb2c6 b2d2e2 d6eef6", 6),
    "alien_rib":    ramp("1a0e1a 2a1628 3e2238 543048 6c4058 845470", 7),
    "membrane2":    ramp("2a1a10 4a3018 6a4a24 8a6a34", 4),
    "garage_conc":  ramp("3a3a38 4e4e4a 62625e 767672 8a8a84", 6),
    "tube":         ramp("8a9aa0 b6c6cc e0eef2 f6fcfe", 4),
})


def panel_grid(c, pw, ph, gap_shade=0.12, bevel=0.1, seed=0, tone=0.04):
    """Rectangular panels pw x ph with dark gaps and a lit top-left bevel; returns (pid, lx, ly, face)."""
    lx, ly = XX % pw, YY % ph
    pid = (YY // ph) * (S // pw) + XX // pw
    face = (lx > 0) & (ly > 0)
    t = rng(seed).normal(0, tone, int(pid.max()) + 1)
    c.shade = np.where(face, 0.55 + t[pid], gap_shade)
    c.shade[face & ((lx == 1) | (ly == 1))] += bevel
    c.shade[face & ((lx == pw - 1) | (ly == ph - 1))] -= bevel
    return pid, lx, ly, face


def seg_digit(pen, d, x, y, w=3, h=5):
    """A stencil-style seven-segment digit."""
    segs = {0: "abcdef", 1: "bc", 2: "abged", 3: "abgcd", 4: "fgbc", 5: "afgcd", 6: "afgedc", 7: "abc", 8: "abcdefg", 9: "abfgcd"}[d]
    m = h // 2
    pts = {"a": [(x, y), (x + w, y)], "b": [(x + w, y), (x + w, y + m)], "c": [(x + w, y + m), (x + w, y + h)],
           "d": [(x, y + h), (x + w, y + h)], "e": [(x, y + m), (x, y + h)], "f": [(x, y), (x, y + m)], "g": [(x, y + m), (x + w, y + m)]}
    for s_ in segs:
        pen.line(pts[s_])
    return pen


@tex("wall_industrial_panel", "Industrial Panels", "wall", "industrial scifi military", "industrial panels steel bolted blue grey numbers factory", "modern")
def wall_industrial_panel():
    """Big bolted blue-grey steel panels with stencilled numbers and oily streaks."""
    r = rng(260100)
    c = Canvas("ind_panel")
    pid, lx, ly, face = panel_grid(c, 32, 32, 0.12, 0.1, 260101)
    c.shade += (fbm(6, 3, 260102) - 0.5) * 0.12
    for x in (3, 16, 28):
        for y in (3, 28):
            for ox in (0, 32):
                for oy in (0, 32):
                    stamp(c.shade, x + ox, y + oy, BOLT_HEAD, BOLT_SHADOW)
    pen = Pen()
    seg_digit(pen, 4, 8, 10, 4, 7)
    seg_digit(pen, 2, 14, 10, 4, 7)
    seg_digit(pen, 1, 44, 42, 4, 7)
    seg_digit(pen, 7, 50, 42, 4, 7)
    stencil(c, pen.mask(), "paint_pale", 260103, 0.6)
    st = np.zeros((S, S))
    for x in r.integers(0, S, 6):
        streak(st, r, x, r.integers(0, S), r.integers(8, 20), width=1, strength=0.7, wander=0.08)
    c.paint((st > 0.3) & face, "oil")
    c.shade -= st * 0.08
    return c.render(dither=0.4, grain=0.25, seed=260104)


@tex("wall_partition", "Office Partition", "wall", "urban", "office partition cubicle fabric panel aluminium grey", "modern")
def wall_partition():
    """Grey-blue fabric cubicle panels in aluminium frames."""
    r = rng(260200)
    c = Canvas("partition")
    c.shade = 0.5 + (white(260201) - 0.5) * 0.12 + (fbm(8, 2, 260202) - 0.5) * 0.06
    fr = (XX % 32 < 2) | (YY % 32 < 2)
    c.paint(fr, "alu_trim")
    c.shade[fr] = 0.6
    c.shade[(XX % 32 == 0) | (YY % 32 == 0)] = 0.8
    c.shade[fr & ((XX % 32 == 1) | (YY % 32 == 1))] = 0.4
    memo = rect(40, 8, 6, 7) | rect(48, 12, 6, 6)
    c.paint(memo, "paper")
    c.shade[memo] = 0.75
    c.shade[memo & (YY % 2 == 0) & (XX % 6 > 0)] -= 0.15
    pin = (XX == 43) & (YY == 8) | (XX == 51) & (YY == 12)
    c.paint(pin, "btn_red")
    c.shade[pin] = 0.7
    c.shade += emboss(memo, 0, 0, 0.12)
    return c.render(dither=0.35, grain=0.25, seed=260203)


@tex("wall_timber_frame", "Timber Frame", "wall", "medieval urban fantasy", "timber frame half timbered beams brick nogging tudor", "modern")
def wall_timber_frame():
    """Exposed oak framing with a diagonal brace, brick nogging between the timbers."""
    r = rng(260300)
    c = Canvas("mortar_light")
    red_brick(c, r, 260301)
    c.shade -= 0.04
    pen = Pen().line([(0, 2), (64, 2)], width=5).line([(0, 34), (64, 34)], width=4).line([(4, 0), (4, 64)], width=6).line(
        [(36, 0), (36, 64)], width=5).line([(8, 36), (34, 62)], width=4).line([(40, 30), (62, 6)], width=4)
    tm = pen.mask()
    c.paint(tm, "oak_dark")
    g = wood_grain(260302, XX + YY // 3, 18, 6.0)
    c.shade[tm] = (0.45 + (g - 0.5) * 0.15)[tm]
    c.shade[tm & ~shift(tm, 1, 0)] += 0.12
    c.shade[tm & ~shift(tm, -1, 0)] -= 0.15
    c.shade += emboss(tm, 0, 0, 0.2, 2) * ~tm
    for x, y in ((4, 2), (36, 2), (4, 34), (36, 34)):
        c.shade[(XX == x) & (YY == y)] = 0.1
    return c.render(dither=0.4, grain=0.25, seed=260303)


@tex("wall_fungus", "Fungal Wall", "wall", "horror fantasy nature", "fungus mushrooms shelf fungi mycelium glowing growth", "modern")
def wall_fungus():
    """A damp wall eaten by shelf fungi and white threads, a few caps glowing green."""
    r = rng(260400)
    c = Canvas("cave_rock")
    h = fbm(4, 4, 260401)
    c.shade = 0.35 + (h - 0.5) * 0.3 + relief(h, 2.0)
    my = np.zeros((S, S))
    for _ in range(18):
        streak(my, r, r.integers(0, S), r.integers(0, S), r.integers(6, 16), width=1, strength=0.8, wander=0.6)
    mm = my > 0.3
    c.paint(mm, "mycel")
    c.shade[mm] = 0.5
    for _ in range(20):
        x, y = r.uniform(0, S), r.uniform(0, S)
        w = r.uniform(4, 9)
        glow = r.random() < 0.25
        cap = Pen().ellipse(x - w, y - w * 0.45, x + w, y + w * 0.45).mask() & (wrapd(YY + 0.5, y) < w * 0.15)
        c.paint(cap, "fungus_glow" if glow else "fungus")
        dy = wrapd(YY + 0.5, y)
        c.shade[cap] = (0.65 - dy * 0.08 + (np.abs(wrapd(XX + 0.5, x)) < 0.6) * 0.05)[cap]
        rim = cap & ~shift(cap, -1, 0)
        c.shade[rim] -= 0.15
        c.shade += emboss(cap, 0, 0, 0.25, 2) * ~cap
        gills = cap & (dy > 0) & (np.abs(wrapd(XX + 0.5, x)) % 2 < 1)
        c.shade[gills] -= 0.1
    return c.render(dither=0.4, grain=0.25, seed=260402)


@tex("wall_flesh", "Flesh Wall", "wall", "horror fantasy scifi", "flesh meat organic veins wet pulsing gore wall", "modern")
def wall_flesh():
    """Folded raw flesh, wet highlights, dark veins and pores."""
    r = rng(260500)
    c = Canvas("flesh")
    fold = np.sin(2 * np.pi * (YY + 6 * fbm(3, 4, 260501)) * 5 / S)
    h = fold * 0.5 + fbm(5, 4, 260502)
    c.shade = 0.42 + (h - 0.5) * 0.25 + relief(h, 2.6)
    vm = np.zeros((S, S), bool)
    for _ in range(7):
        x, y = r.uniform(0, S, 2)
        a = r.uniform(0, 6.28)
        pts = []
        for k in range(14):
            a += r.normal(0, 0.4)
            x, y = x + math.cos(a) * 3, y + math.sin(a) * 3
            pts.append((x, y))
        vm |= Pen().line(pts, width=1).mask()
    c.paint(vm, "flesh_vein")
    c.shade[vm] = 0.55
    c.shade += emboss(vm, 0.1, 0.0, 0.0)
    pores = white(260503) < 0.02
    c.shade[pores] = 0.1
    wet = (relief(h, 2.6) > 0.08) & (white(260504) < 0.4)
    c.shade[wet] += 0.2
    return c.render(dither=0.4, grain=0.25, seed=260505)


@tex("wall_camo_paint", "Camouflage Paint", "wall", "military", "camouflage painted steel desert khaki brown splinter plates", "modern")
def wall_camo_paint():
    """Steel plates sprayed in a three-colour desert camouflage, chipped at the seams."""
    r = rng(260600)
    c = Canvas("camo_sand")
    pid, lx, ly, face = panel_grid(c, 32, 64, 0.15, 0.06, 260601, 0.02)
    a = fbm(3, 4, 260602) + (fbm(12, 2, 260603) - 0.5) * 0.15
    b = fbm(3, 4, 260604) + (fbm(12, 2, 260605) - 0.5) * 0.15
    c.paint(face & (a > 0.56), "camo_khaki")
    c.paint(face & (b > 0.62), "camo_choc")
    c.shade[face] += (fbm(8, 3, 260606) - 0.5)[face] * 0.1
    chip_paint(c, face, 260607, 0.82, bias=np.where((lx < 4) | (lx > 27), 0.12, 0.0))
    for y in (4, 30, 56):
        for x in (4, 28):
            stamp(c.shade, x, y, RIVET_HEAD, RIVET_SHADOW)
    return c.render(dither=0.4, grain=0.25, seed=260608)


@tex("wall_tactical", "Tactical Fabric", "wall", "military", "tactical fabric digital camouflage nylon webbing grey", "modern")
def wall_tactical():
    """Grey digital-camouflage nylon stretched taut, crossed by stitched webbing straps."""
    r = rng(260700)
    c = Canvas("camo_grey")
    px = (XX // 2, YY // 2)
    blocks = (fbm(4, 3, 260701) + (rng(260702).random((32, 32))[px[1], px[0]] - 0.5) * 0.35)
    c.paint(blocks > 0.58, "camo_dkgrey")
    c.paint(blocks < 0.38, "olive_pale")
    c.shade = 0.5 + ((XX + YY) % 2) * 0.03 + (fbm(8, 2, 260703) - 0.5) * 0.08
    for y0 in (12, 44):
        web = (YY >= y0) & (YY < y0 + 6)
        c.paint(web, "camo_dkgrey")
        c.shade[web] = (0.5 + (XX % 4 == 0) * 0.08 + (YY == y0) * 0.15 - (YY == y0 + 5) * 0.15)[web]
        stitch = web & ((YY == y0 + 1) | (YY == y0 + 4)) & (XX % 4 == 1)
        c.shade[stitch] += 0.15
        c.shade += emboss(web, 0, 0, 0.15) * ~web
    for x0 in (20, 52):
        bt = rect(x0, 11, 5, 8) | rect(x0, 43, 5, 8)
        c.paint(bt, "rubber_seal")
        c.shade[bt] = 0.45
        c.shade += emboss(bt, 0.12, 0.12, 0.15)
    return c.render(dither=0.35, grain=0.2, seed=260704)


@tex("wall_canvas", "Army Canvas", "wall", "military hunting postapoc", "canvas tent wall olive fabric grommets ties field", "modern")
def wall_canvas():
    """Olive tent canvas, creased and sagging, with grommets and tie-down tapes."""
    r = rng(260800)
    c = Canvas("army_canvas")
    sag = np.cos(2 * np.pi * XX / 32) * 0.08
    c.shade = 0.5 + sag + (fbm(4, 3, 260801) - 0.5) * 0.15 + ((XX + YY) % 2) * 0.03
    crease = np.zeros((S, S))
    for _ in range(6):
        streak(crease, r, r.integers(0, S), r.integers(0, S), r.integers(10, 26), width=1, strength=1.0, wander=0.25)
    c.shade += np.where(crease > 0.3, -0.12, 0) + np.where(shift(crease > 0.3, 0, -1) & ~(crease > 0.3), 0.08, 0)
    seam = (XX % 32 == 31)
    c.shade[seam] -= 0.15
    c.shade[XX % 32 == 30] += 0.05
    for x in (31, 63):
        for y in (8, 40):
            g = np.hypot(wrapd(XX + 0.5, x), wrapd(YY + 0.5, y))
            ring = (g > 0.8) & (g < 2.2)
            c.paint(ring, "brass")
            c.shade[ring] = 0.55
            c.shade[g <= 0.8] = 0.05
    tape = rect(10, 54, 12, 2) | rect(42, 54, 12, 2)
    c.paint(tape, "olive_pale")
    c.shade[tape] = 0.5
    grime(c, 260802, 0.5, 0.3)
    return c.render(dither=0.4, grain=0.25, seed=260803)


@tex("wall_armor", "Armour Plate", "wall", "military scifi industrial", "armour plate thick steel heavy bolts welded tank", "modern")
def wall_armor():
    """Thick armour plates with welded seams and heavy bolts, scarred by impacts."""
    r = rng(260900)
    c = Canvas("armor")
    lx = XX % 32
    ly = (YY + (XX // 32) * 16) % 32
    pid = ((YY + (XX // 32) * 16) // 32 % 2) * 2 + XX // 32
    face = (lx > 1) & (ly > 1)
    t = r.normal(0, 0.04, 4)
    c.shade = np.where(face, 0.5 + t[pid], 0.2) + (fbm(8, 3, 260901) - 0.5) * 0.1
    c.shade[face & ((lx == 2) | (ly == 2))] += 0.12
    c.shade[face & ((lx == 31) | (ly == 31))] -= 0.12
    weld = ~face & (white(260902) < 0.6)
    c.shade[weld] = 0.35
    for x in (6, 26):
        for y in (6, 26):
            for ox in (0, 32):
                yy = (y + ox // 2) % S
                d = np.hypot(wrapd(XX + 0.5, x + ox), wrapd(YY + 0.5, yy))
                hd = d < 2.2
                c.shade[hd] = (0.7 - (wrapd(XX + 0.5, x + ox) + wrapd(YY + 0.5, yy)) * 0.08)[hd]
                c.shade[(d < 3.0) & ~hd & (wrapd(YY + 0.5, yy) > 0)] -= 0.12
    for x, y in ((18, 44), (46, 14)):
        d = np.hypot(wrapd(XX + 0.5, x), wrapd(YY + 0.5, y))
        c.shade[d < 2] -= 0.2
        c.shade[(d >= 2) & (d < 3.4)] += 0.12
    scratches(c, r, 10, 0.1)
    return c.render(dither=0.4, grain=0.25, seed=260903)


@tex("wall_composite", "Composite Panels", "wall", "scifi urban", "composite panels white sci-fi smooth seams future clean", "modern")
def wall_composite():
    """Smooth pale composite panels with chamfered seams and recessed light slots."""
    r = rng(261000)
    c = Canvas("composite")
    lx, ly = XX % 32, YY % 16
    pid = (YY // 16) * 2 + XX // 32
    t = r.normal(0, 0.03, 8)
    c.shade = 0.62 + t[pid] - ly * 0.006
    seam = (lx == 0) | (ly == 0)
    c.shade[seam] = 0.25
    c.shade[(lx == 1) | (ly == 1)] += 0.08
    c.shade[(lx == 31) | (ly == 15)] -= 0.08
    slot = (ly >= 7) & (ly <= 8) & (lx > 6) & (lx < 25) & ((YY // 16) % 2 == 1)
    c.paint(slot, "glow_cyan")
    c.shade[slot] = 0.85
    vent = (ly >= 4) & (ly <= 11) & (lx > 26) & (lx < 30) & (YY % 2 == 0) & ((YY // 16) % 2 == 0)
    c.shade[vent] -= 0.25
    return c.render(dither=0.3, grain=0.15, seed=261001)


@tex("wall_energy", "Energy Panel", "wall", "scifi", "energy panel glowing blue lines circuits power conduit", "modern")
def wall_energy():
    """Dark panels traced with glowing blue energy channels and junction nodes."""
    r = rng(261100)
    c = Canvas("scifi_dark")
    pid, lx, ly, face = panel_grid(c, 32, 32, 0.08, 0.06, 261101)
    c.shade -= 0.15
    ch = np.zeros((S, S), bool)
    for x0, y0, pts in ((0, 0, [(6, 0), (6, 10), (16, 16), (16, 32)]), (32, 0, [(0, 22), (12, 22), (18, 16), (32, 16)]),
                        (0, 32, [(0, 8), (10, 8), (10, 24), (26, 24), (26, 32)]), (32, 32, [(20, 0), (20, 12), (8, 18), (8, 32)])):
        ch |= Pen().line([(x0 + x, y0 + y) for x, y in pts], width=1).mask()
    c.paint(ch, "energy")
    c.shade[ch] = 0.95
    halo = dilate(ch) & ~ch
    c.paint(halo, "energy")
    c.shade[halo] = 0.45
    for x, y in ((6, 10), (16, 16), (44, 22), (10, 40), (26, 56), (52, 44)):
        nd = disc(x, y, 1.6)
        c.paint(nd, "glow_white")
        c.shade[nd] = 0.9
    return c.render(dither=0.3, grain=0.15, seed=261102)


@tex("wall_holo", "Holographic Wall", "wall", "scifi", "hologram holographic display cyan scanlines interface glass", "modern")
def wall_holo():
    """Dark glass alive with cyan holographic readouts: graphs, rings and scanlines."""
    r = rng(261200)
    c = Canvas("holo")
    c.shade = 0.15 + (fbm(4, 3, 261201) - 0.5) * 0.08 + (YY % 2) * 0.04
    pen = Pen()
    pen.ellipse(6, 8, 26, 28).ellipse(10, 12, 22, 24)
    pts = [(32 + k * 2, 22 - 8 * abs(math.sin(k * 0.9)) - k * 0.3) for k in range(14)]
    pen.line(pts).line([(32, 24), (60, 24)]).line([(32, 6), (32, 24)])
    for k in range(6):
        pen.line([(6, 36 + k * 4), (6 + int(r.integers(8, 26)), 36 + k * 4)])
    for k in range(5):
        h = int(r.integers(4, 16))
        pen.poly([(40 + k * 4, 58), (42 + k * 4, 58), (42 + k * 4, 58 - h), (40 + k * 4, 58 - h)])
    m = pen.mask()
    c.shade[m] = 0.85
    c.shade[dilate(m) & ~m] += 0.12
    c.shade[(YY % 4 == 0)] -= 0.05
    gl = (np.abs(wrapd(XX - YY, 10)) < 3)
    c.shade[gl] += 0.06
    return c.render(dither=0.3, grain=0.15, seed=261202)


@tex("wall_contaminated", "Contaminated Lab", "wall", "scifi horror", "contaminated lab wall toxic green black spill panels hazard", "modern")
def wall_contaminated():
    """White lab panels splashed and running with a black-green contaminant."""
    r = rng(261300)
    c = Canvas("lab_white")
    pid, lx, ly, face = panel_grid(c, 32, 32, 0.25, 0.06, 261301, 0.02)
    con = blob_mask(261302, 0.22, 3, 4, 0.4, 261303)
    st = np.zeros((S, S))
    for x in r.integers(0, S, 9):
        streak(st, r, x, r.integers(0, 30), r.integers(12, 34), width=int(r.integers(1, 3)), strength=0.9, wander=0.06)
    con |= st > 0.3
    c.paint(con, "contam")
    c.shade[con] = (0.4 + (fbm(8, 3, 261304) - 0.5) * 0.3)[con]
    c.shade[tide_ring(con)] -= 0.1
    glint = con & (white(261305) < 0.04)
    c.shade[glint] = 0.9
    tape = (np.abs(wrapd(YY + 0.5, 48)) < 2)
    hazard_paint(c, tape & ~con, 261306, 8, 0.8)
    return c.render(dither=0.35, grain=0.2, seed=261307)


@tex("wall_corrupted", "Corrupted Lab", "wall", "scifi horror fantasy", "corrupted lab panels alien growth purple veins infected glitch", "modern")
def wall_corrupted():
    """Lab panels being overgrown: purple veined growth bursting through the seams."""
    r = rng(261400)
    c = Canvas("lab_white")
    pid, lx, ly, face = panel_grid(c, 32, 32, 0.25, 0.06, 261401, 0.03)
    c.shade -= 0.08
    grow = fbm(3, 4, 261402) + (1 - np.minimum(np.minimum(lx, 31 - lx), np.minimum(ly, 31 - ly)) / 16) * 0.35
    gm = grow > 0.72
    c.paint(gm, "corrupt")
    c.shade[gm] = (0.4 + relief(fbm(8, 3, 261403), 2.0) + (grow - 0.7) * 0.6)[gm]
    vein = gm & (np.abs(np.sin(fbm(6, 3, 261404) * 30)) < 0.25)
    c.shade[vein] += 0.25
    c.shade += emboss(gm, 0.1, 0.0, 0.2, 2) * ~gm
    pus = gm & (white(261405) < 0.015)
    c.paint(dilate(pus) & gm, "alien_glow")
    c.shade[dilate(pus) & gm] = 0.8
    return c.render(dither=0.35, grain=0.2, seed=261406)


@tex("wall_ward", "Two-tone Ward Paint", "wall", "horror urban", "hospital ward paint two tone green cream handrail medical", "modern")
def wall_ward():
    """Institutional two-tone paint: green below, cream above, a wooden handrail between, scuffed."""
    r = rng(261500)
    c = Canvas("ward_cream")
    plaster_wall(c, 261501, 0.6, "ward_cream")
    low = YY >= 36
    c.paint(low, "ward_green")
    c.shade[low] = (0.55 + (fbm(4, 3, 261502) - 0.5) * 0.1)[low]
    line = (YY == 36)
    c.paint(line, "ward_green")
    c.shade[line] = 0.3
    rail = rect(0, 30, 64, 4)
    c.paint(rail, "oak")
    c.shade[rail] = (0.5 + (YY == 30) * 0.2 - (YY == 33) * 0.2)[rail]
    c.shade += emboss(rail, 0, 0, 0.25, 2) * ~rail
    for x in (14, 46):
        br = rect(x, 34, 2, 3)
        c.paint(br, "chrome")
        c.shade[br] = 0.6
    scuffs(c, r, 14, 50, 63, 0.2)
    peel(c, 261503, 0.8, "plaster_core", 0.6)
    return c.render(dither=0.35, grain=0.25, seed=261504)


@tex("wall_blood_concrete", "Bloodied Concrete", "wall", "horror postapoc", "blood concrete stained smear handprints gore wall", "modern")
def wall_blood_concrete():
    """Stained concrete with a long smear of dried blood and bloody handprints."""
    r = rng(261700)
    c = Canvas("concrete")
    plain_concrete(c, r, 261701)
    grime(c, 261702, 0.5, 0.3)
    smear = (np.abs(wrapd(YY + 0.5, 22 + XX * 0.0 + np.sin(XX * 0.15) * 3)) < 3 + fbm(8, 2, 261703) * 3) & (XX > 6) & (XX < 54)
    c.paint(smear & (white(261704) < 0.9), "blood_dry")
    c.shade[smear] = (0.4 + (fbm(8, 3, 261705) - 0.5) * 0.3)[smear]
    blood_splat(c, r, 50, 40, 4, 261706, drips=4, fresh=False)
    for hx, hy in ((14, 40), (26, 46)):
        hm = handprint(hx, hy)
        c.paint(hm, "blood")
        c.shade[hm] = 0.35
    return c.render(dither=0.4, grain=0.3, seed=261707)


@tex("wall_lockers", "Lockers", "wall", "urban military industrial horror", "lockers metal locker room vents doors school gym", "modern")
def wall_lockers():
    """A row of tall painted steel lockers with vent slots, handles and number plates."""
    r = rng(261800)
    c = Canvas("locker")
    lx = XX % 16
    did = XX // 16
    t = r.normal(0, 0.04, 4)
    c.shade = 0.5 + t[did] + (fbm(8, 3, 261801) - 0.5) * 0.06
    c.shade[lx == 0] = 0.15
    c.shade[lx == 1] += 0.1
    c.shade[lx == 15] -= 0.12
    vent = (lx > 4) & (lx < 12) & (((YY > 4) & (YY < 13)) | ((YY > 50) & (YY < 59))) & (YY % 2 == 0)
    c.shade[vent] = 0.15
    c.shade[shift(vent, 1, 0) & ~vent] += 0.08
    hd = (lx >= 11) & (lx <= 12) & (YY > 28) & (YY < 36)
    c.paint(hd, "chrome")
    c.shade[hd] = 0.6
    plate = (lx > 4) & (lx < 11) & (YY > 17) & (YY < 21)
    c.paint(plate, "paper")
    c.shade[plate] = 0.7
    dent = disc(37, 44, 3)
    c.shade[dent] -= 0.1
    scratches(c, r, 12, 0.1)
    chip_paint(c, np.ones((S, S), bool), 261802, 0.86)
    return c.render(dither=0.35, grain=0.25, seed=261803)


@tex("wall_racking", "Pallet Racking", "wall", "industrial urban", "pallet racking warehouse shelves boxes orange blue storage", "modern")
def wall_racking():
    """Orange and blue warehouse racking loaded with cardboard boxes on pallets."""
    r = rng(261900)
    c = Canvas("roof_dark")
    c.shade = 0.3 + (fbm(4, 3, 261901) - 0.5) * 0.1
    for y0 in (0, 32):
        for x0, w in ((4, 12), (17, 10), (36, 14), (51, 9)):
            hgt = int(r.integers(14, 26))
            bx = rect(x0, y0 + 28 - hgt, w, hgt)
            c.paint(bx, "cardboard")
            c.shade[bx] = (0.55 + r.normal(0, 0.06) + ((XX - x0) == 0) * 0.1 - ((XX - x0) == w - 1) * 0.12)[bx]
            tape = bx & (np.abs(XX - (x0 + w // 2)) < 1)
            c.shade[tape] += 0.1
            c.shade += emboss(bx, 0, 0, 0.15) * ~bx
        pal = rect(0, y0 + 28, 64, 2)
        c.paint(pal, "oak")
        c.shade[pal] = 0.5
        beam = rect(0, y0 + 30, 64, 2)
        c.paint(beam, "rack_orange")
        c.shade[beam] = (0.6 + (YY == y0 + 30) * 0.15)[beam]
    up = (XX % 32 < 2)
    c.paint(up, "rack_blue")
    c.shade[up] = (0.55 + (XX % 32 == 0) * 0.15 - (YY % 4 == 0) * 0.25)[up]
    return c.render(dither=0.35, grain=0.2, seed=261902)


@tex("wall_shop_shelves", "Shop Shelves", "wall", "urban postapoc", "shop shelves goods groceries store supermarket cans boxes", "modern")
def wall_shop_shelves():
    """Shop shelving stacked with colourful packets, cans and bottles."""
    r = rng(262000)
    c = Canvas("galv_white")
    c.shade = 0.2 + (fbm(4, 3, 262001) - 0.5) * 0.05
    names = ("goods_a", "goods_b", "goods_c", "goods_d", "cardboard", "paper")
    for y0 in (0, 16, 32, 48):
        x = 0
        while x < 64:
            w = int(r.integers(3, 7))
            h = int(r.integers(6, 13))
            name = names[int(r.integers(0, len(names)))]
            it = rect(x, y0 + 14 - h, min(w - 1, 64 - x), h)
            c.paint(it, name)
            c.shade[it] = (0.55 + ((XX - x) == 0) * 0.15 - ((YY - (y0 + 14 - h)) > h - 3) * 0.05 + ((YY - (y0 + 14 - h)) == 2) * 0.2)[it]
            x += w
        sh = rect(0, y0 + 14, 64, 2)
        c.paint(sh, "galv_white")
        c.shade[sh] = (0.7 - (YY == y0 + 15) * 0.25)[sh]
    return c.render(dither=0.3, grain=0.2, seed=262002)


@tex("wall_bookshelf", "Bookshelves", "wall", "urban fantasy medieval horror classic", "bookshelves books library shelves study wood", "modern")
def wall_bookshelf():
    """Wooden shelves packed with leaning books of every colour and height."""
    r = rng(262100)
    c = Canvas("oak_dark")
    c.shade = 0.18 + (fbm(4, 3, 262101) - 0.5) * 0.05
    names = ("book_a", "book_b", "book_c", "book_d", "leather", "paper")
    for y0 in (0, 16, 32, 48):
        x = 1
        while x < 63:
            w = int(r.integers(2, 4))
            h = int(r.integers(9, 14))
            name = names[int(r.integers(0, len(names)))]
            bk = rect(x, y0 + 14 - h, min(w, 63 - x), h)
            c.paint(bk, name)
            c.shade[bk] = (0.55 + r.normal(0, 0.06) + ((XX - x) == 0) * 0.15 + ((YY - (y0 + 14 - h)) % 5 == 2) * 0.2)[bk]
            x += w + (1 if r.random() < 0.15 else 0)
        sh = rect(0, y0 + 14, 64, 2)
        c.paint(sh, "oak")
        c.shade[sh] = (0.6 - (YY == y0 + 15) * 0.25)[sh]
    side = (XX == 0) | (XX == 63)
    c.paint(side, "oak")
    c.shade[side] = 0.45
    return c.render(dither=0.3, grain=0.2, seed=262102)


@tex("wall_chalkboard", "Chalkboard", "wall", "urban horror", "chalkboard school classroom blackboard chalk writing", "modern")
def wall_chalkboard():
    """A green chalkboard in a wooden frame, half-erased lessons and a chalk tray."""
    r = rng(262200)
    c = Canvas("ward_cream")
    plaster_wall(c, 262201, 0.6, "ward_cream")
    bd = rect(0, 6, 64, 42)
    c.paint(bd, "chalk")
    c.shade[bd] = (0.5 + (fbm(4, 3, 262202) - 0.5) * 0.2)[bd]
    smear = bd & (fbm(3, 3, 262203) > 0.6)
    c.shade[smear] += 0.1
    pen = Pen()
    for y in (12, 18, 24):
        x = 4
        while x < 40:
            w = int(r.integers(3, 8))
            pen.line([(x, y), (x + w, y - 1), (x + w + 1, y + 1)])
            x += w + 3
    seg_digit(pen, 2, 44, 12, 3, 5)
    pen.line([(49, 14), (51, 14)]).line([(50, 13), (50, 15)])
    seg_digit(pen, 3, 53, 12, 3, 5)
    pen.line([(44, 20), (58, 20)])
    pen.ellipse(8, 30, 20, 42).line([(24, 40), (36, 30), (44, 40)])
    ch = pen.mask() & bd
    c.paint(ch, "chalk_line")
    c.shade[ch] = (0.6 + (white(262204) - 0.5) * 0.4)[ch]
    fr = (rect(0, 5, 64, 2) | rect(0, 47, 64, 2)) & ~bd | rect(0, 47, 64, 3)
    c.paint(fr, "oak")
    c.shade[fr] = (0.55 + (YY == 47) * 0.15)[fr]
    c.shade += emboss(fr, 0, 0, 0.2) * ~fr
    for x in (20, 23, 40):
        st = rect(x, 46, 2, 1)
        c.paint(st, "paper")
        c.shade[st] = 0.9
    return c.render(dither=0.3, grain=0.2, seed=262205)


@tex("floor_steel", "Steel Plate Floor", "floor", "industrial military scifi", "steel plate floor welded bolts industrial heavy", "modern")
def floor_steel():
    """Heavy welded steel floor plates, bolted at the corners, worn bright where walked."""
    r = rng(262300)
    c = Canvas("steel_plate")
    pid, lx, ly, face = panel_grid(c, 32, 32, 0.2, 0.06, 262301, 0.03)
    c.shade += (fbm(6, 3, 262302) - 0.5) * 0.12
    walk = np.abs(wrapd(XX + 0.5 + (fbm(2, 3, 262303) - 0.5) * 6, 32)) < 7
    c.shade[walk & face] += 0.07
    for x in (3, 28):
        for y in (3, 28):
            for ox in (0, 32):
                for oy in (0, 32):
                    stamp(c.shade, x + ox, y + oy, SCREW_HEAD, SCREW_SHADOW)
    scratches(c, r, 18, 0.1)
    c.paint(face & (fbm(4, 3, 262304) > 0.66) & (white(262305) < 0.6), "oxide")
    return c.render(dither=0.4, grain=0.25, seed=262306)


@tex("floor_bunker", "Bunker Floor", "floor", "military", "bunker floor painted concrete grey green stencil drain military", "modern")
def floor_bunker():
    """Grey-green painted concrete, worn through on the walkways, with a stencilled arrow and a drain."""
    r = rng(262400)
    c = Canvas("bunker_floor")
    plain_noise(c, 262401, 0.52, 0.15, 0.08)
    wear = (fbm(4, 4, 262402) + (white(262403) - 0.5) * 0.2 > 0.66)
    c.paint(wear, "conc_dark")
    c.shade[wear] = 0.45
    c.shade[(XX % 32 == 0) | (YY % 32 == 0)] -= 0.12
    arrow = Pen().poly([(10, 18), (22, 18), (22, 14), (30, 21), (22, 28), (22, 24), (10, 24)]).mask()
    stencil(c, arrow, "step_yellow", 262404, 0.6)
    dr = rect(42, 42, 12, 12)
    c.paint(dr, "iron_black")
    c.shade[dr] = np.where((XX % 3 == 0), 0.1, 0.5)[dr]
    c.shade += emboss(dr, 0.1, 0.1, 0.0)
    return c.render(dither=0.4, grain=0.25, seed=262405)


@tex("floor_hangar", "Hangar Floor", "floor", "military industrial scifi", "hangar floor sealed concrete yellow lines tie down rings", "modern")
def floor_hangar():
    """Sealed hangar concrete with a yellow guide line, tie-down rings and tyre marks."""
    r = rng(262500)
    c = Canvas("hangar_floor")
    plain_noise(c, 262501, 0.55, 0.12, 0.05)
    c.shade[(XX % 64 == 0) | (YY % 64 == 0)] -= 0.12
    c.shade += np.clip(1 - np.abs(wrapd(XX + YY, 30)) / 14, 0, 1) * 0.05
    gl = np.abs(wrapd(XX + 0.5, 20)) < 1.5
    stencil(c, gl, "step_yellow", 262502, 0.62, 0.9)
    for x, y in ((44, 12), (44, 44)):
        d = np.hypot(wrapd(XX + 0.5, x), wrapd(YY + 0.5, y))
        ring = (d > 1.2) & (d < 2.8)
        c.paint(ring, "galv_dull")
        c.shade[ring] = 0.55
        c.shade[d <= 1.2] = 0.1
    tm = np.zeros((S, S))
    for x0 in (30, 36):
        tm += np.clip(1 - np.abs(wrapd(XX + 0.5 - np.sin(YY / S * 2 * np.pi) * 3, x0)) / 2, 0, 1) * (fbm(4, 2, 262503 + x0) > 0.45)
    c.shade -= tm * 0.12
    c.paint((fbm(4, 3, 262504) > 0.7) & (white(262505) < 0.5), "oil")
    return c.render(dither=0.35, grain=0.2, seed=262506)


@tex("floor_reactor", "Reactor Grating", "floor", "scifi industrial", "reactor grating glowing blue below floor grid hot", "modern")
def floor_reactor():
    """Heavy grating over a glowing blue reactor well."""
    r = rng(262600)
    c = Canvas("glow_blue")
    glow = 0.55 + (fbm(3, 3, 262601) - 0.5) * 0.3
    c.shade = glow
    bar = (XX % 8 < 2) | (YY % 8 < 2)
    c.paint(bar, "steel_plate")
    c.shade[bar] = (0.5 + (XX % 8 == 0) * 0.15 * (YY % 8 >= 2) + (YY % 8 == 0) * 0.15 - (YY % 8 == 1) * 0.1)[bar]
    frame = (XX % 32 < 3) | (YY % 32 < 3)
    c.paint(frame, "steel_plate")
    c.shade[frame] = (0.4 + ((XX % 32 == 0) | (YY % 32 == 0)) * 0.2)[frame]
    c.shade[~bar & shift(bar, 1, 1)] -= 0.2
    return c.render(dither=0.35, grain=0.2, seed=262602)


@tex("floor_flesh", "Flesh Floor", "floor", "horror fantasy scifi", "flesh floor organic meat veins wet gore", "modern")
def floor_flesh():
    """A floor of raw living tissue: lumpy, veined and glistening."""
    r = rng(262700)
    c = Canvas("flesh")
    cid, d1, d2 = voronoi(6, 6, 262701, jitter=0.9, warp=3.0)
    e = d2 - d1
    h = np.sqrt(np.clip(e / 6, 0, 1)) + (fbm(6, 3, 262702) - 0.5) * 0.4
    c.shade = 0.4 + h * 0.2 + relief(h, 2.0)
    gr = e < 1.2
    c.paint(gr, "flesh_vein")
    c.shade[gr] = 0.4
    wet = white(262703) < 0.03
    c.shade[wet & ~gr] += 0.25
    blood_splat(c, r, 20, 40, 5, 262704, drips=0, fresh=True)
    return c.render(dither=0.4, grain=0.25, seed=262705)


@tex("floor_hive", "Hive Resin", "floor", "scifi horror", "alien hive resin floor eggs slime organic dark", "modern")
def floor_hive():
    """Dark alien resin poured over everything, ridged, slick, with a cluster of leathery eggs."""
    r = rng(262800)
    c = Canvas("alien_rib")
    ridge = np.sin(2 * np.pi * (XX + 8 * fbm(3, 4, 262801)) * 6 / S)
    h = ridge * 0.4 + fbm(5, 4, 262802)
    c.shade = 0.35 + (h - 0.5) * 0.2 + relief(h, 2.5)
    sl = fbm(4, 3, 262803) > 0.62
    c.paint(sl, "slime")
    c.shade[sl] = (0.4 + relief(h, 2.0))[sl]
    for x, y in ((40, 40), (47, 44), (42, 49), (50, 52)):
        egg = Pen().ellipse(x - 3, y - 4, x + 3, y + 4).mask()
        c.paint(egg, "membrane2")
        c.shade[egg] = (0.5 - wrapd(XX + 0.5, x) * 0.05 - wrapd(YY + 0.5, y) * 0.04)[egg]
        top = egg & (np.abs(wrapd(XX + 0.5, x)) < 1.5) & (wrapd(YY + 0.5, y) < -2.5)
        c.shade[top] = 0.15
        c.shade += emboss(egg, 0, 0, 0.25, 2) * ~egg
    return c.render(dither=0.4, grain=0.25, seed=262804)


@tex("floor_office_carpet", "Office Carpet Tiles", "floor", "urban", "carpet tiles office grey blue floor modern", "modern")
def floor_office_carpet():
    """Grey-blue carpet tiles laid in alternating directions, a coffee stain."""
    r = rng(262900)
    c = Canvas("office_carpet")
    tid, ux, uy = grid_layout(16, 16)
    alt = ((XX // 16) + (YY // 16)) % 2
    ribs = np.where(alt == 0, XX % 2, YY % 2)
    c.shade = 0.55 + ribs * 0.12 + (white(262901) - 0.5) * 0.12 + r.normal(0, 0.05, int(tid.max()) + 1)[tid]
    c.shade[(ux == 0) | (uy == 0)] -= 0.15
    st = ragged(r, 44, 20, 4, 3, 14, 0.3)
    c.shade[st] -= 0.12
    c.shade[tide_ring(st)] -= 0.08
    return c.render(dither=0.3, grain=0.25, seed=262902)


@tex("floor_asphalt", "Asphalt", "floor", "urban military postapoc", "asphalt road tarmac parking lines street car park", "modern")
def floor_asphalt():
    """Worn black asphalt with a white painted line, a tar-sealed crack and an oil stain."""
    r = rng(263000)
    c = Canvas("asphalt")
    c.shade = 0.45 + (white(263001) - 0.5) * 0.35 + (fbm(4, 3, 263002) - 0.5) * 0.15
    agg = white(263003) < 0.06
    c.shade[agg] += 0.2
    ln = np.abs(wrapd(XX + 0.5, 4)) < 2
    stencil(c, ln, "paint_white", 263004, 0.6, 0.84)
    m = crack(r, 30, 0, 64, 1.5, 0.35, 0.05)
    tar = dilate(m)
    c.paint(tar, "tar")
    c.shade[tar] = 0.3
    oil = ragged(r, 44, 40, 7, 5, 14, 0.3)
    c.paint(oil, "oil")
    c.shade[oil] = 0.35
    return c.render(dither=0.35, grain=0.3, seed=263005)


@tex("floor_paving", "Paving Slabs", "floor", "urban", "paving slabs pavement sidewalk concrete flags street", "modern")
def floor_paving():
    """Square concrete paving slabs, one cracked, gum spots and weeds in the joints."""
    r = rng(263100)
    c = Canvas("slab")
    tid, ux, uy = grid_layout(32, 32)
    face = (ux > 0) & (uy > 0)
    t = r.normal(0, 0.04, int(tid.max()) + 1)
    c.shade = np.where(face, 0.55 + t[tid] + (fbm(8, 3, 263101) - 0.5) * 0.1, 0.25)
    c.shade[face & ((ux == 1) | (uy == 1))] += 0.06
    draw_crack(c, crack(r, 36, 36, 26, 0.7, 0.3, 0.05), 0.3, 0.06)
    weed = ~face & (white(263102) < 0.3) & (fbm(6, 2, 263103) > 0.55)
    c.paint(dilate(weed) & (white(263104) < 0.5), "grass")
    gum = (white(263105) < 0.004) & face
    c.shade[dilate(gum)] -= 0.15
    return c.render(dither=0.35, grain=0.25, seed=263106)


@tex("floor_platform", "Station Platform", "floor", "urban", "platform edge subway station tactile yellow warning strip", "modern")
def floor_platform():
    """Station platform: worn terrazzo, a white edge line and a strip of yellow tactile studs."""
    r = rng(263200)
    c = Canvas("slab")
    c.shade = 0.55 + (fbm(6, 3, 263201) - 0.5) * 0.1
    chips = white(263202) < 0.15
    c.shade[chips] += (white(263203)[chips] - 0.5) * 0.3
    strip = (XX >= 44) & (XX < 58)
    c.paint(strip, "tactile")
    c.shade[strip] = 0.5
    stud = strip & (np.hypot((XX - 44) % 4 - 1.5, YY % 4 - 1.5) < 1.2)
    c.shade[stud] = (0.7 - ((YY % 4) - 1.5) * 0.1)[stud]
    edge = XX >= 60
    c.paint(edge, "paint_white")
    c.shade[edge] = 0.6
    c.shade[XX == 63] = 0.2
    grime(c, 263204, 0.55, 0.25)
    return c.render(dither=0.35, grain=0.25, seed=263205)


@tex("ceil_factory", "Factory Roof", "ceiling", "industrial postapoc", "factory roof sawtooth skylights trusses glass ceiling", "modern")
def ceil_factory():
    """A sawtooth factory roof: grimy glazing strips between steel trusses."""
    r = rng(263300)
    c = Canvas("truss")
    c.shade = 0.3 + (fbm(4, 3, 263301) - 0.5) * 0.08
    for y0 in (0, 32):
        gl = (YY >= y0 + 4) & (YY < y0 + 18)
        c.paint(gl, "sky_refl")
        c.shade[gl] = (0.55 - (YY - y0 - 4) * 0.012 + (fbm(6, 3, 263302) - 0.5) * 0.2)[gl]
        bars = gl & (XX % 8 == 0)
        c.paint(bars, "truss")
        c.shade[bars] = 0.4
        dirt = gl & (fbm(8, 3, 263303) > 0.6)
        c.shade[dirt] -= 0.15
        slope = (YY >= y0 + 18) & (YY < y0 + 30)
        c.shade[slope] = (0.25 + (YY - y0 - 18) * 0.012)[slope]
        tr = rect(0, y0 + 30, 64, 2)
        c.shade[tr] = 0.55
    return c.render(dither=0.35, grain=0.2, seed=263304)


@tex("ceil_hospital", "Hospital Ceiling", "ceiling", "horror urban", "hospital ceiling tiles light curtain track stains", "modern")
def ceil_hospital():
    """Ceiling tiles with a flat panel light and a bed-curtain track, a damp stain spreading."""
    r = rng(263400)
    c = Canvas("ceil_white2")
    tid, ux, uy = grid_layout(16, 16)
    c.shade = 0.6 + (fbm(8, 3, 263401) - 0.5) * 0.06 + ((white(263402) < 0.2) * -0.04)
    c.shade[(ux == 0) | (uy == 0)] = 0.35
    lt = rect(17, 17, 15, 15)
    c.paint(lt, "light_panel")
    c.shade[lt] = (0.85 + (((XX - 17) % 4 == 0) * -0.1))[lt]
    track = rect(0, 50, 64, 2)
    c.paint(track, "alu_trim")
    c.shade[track] = (0.6 + (YY == 50) * 0.2)[track]
    for x in range(4, 64, 8):
        c.shade[(XX == x) & (YY == 52)] = 0.4
    st = ragged(r, 48, 20, 9, 7, 16, 0.4)
    c.paint(st, "ceil_stain")
    c.shade[st] = (0.5 + (fbm(8, 2, 263403) - 0.5) * 0.2)[st]
    c.shade[tide_ring(st)] -= 0.1
    return c.render(dither=0.3, grain=0.2, seed=263404)


@tex("ceil_lab", "Lab Ceiling", "ceiling", "scifi urban", "lab ceiling clean white panels vent light strip sterile", "modern")
def ceil_lab():
    """Sealed white ceiling panels with a long light strip and a round air diffuser."""
    r = rng(263500)
    c = Canvas("ceil_white2")
    pid, lx, ly, face = panel_grid(c, 32, 32, 0.4, 0.04, 263501, 0.01)
    c.shade += 0.1
    strip = (np.abs(wrapd(YY + 0.5, 16)) < 2) & (XX % 32 > 3) & (XX % 32 < 29)
    c.paint(strip, "light_panel")
    c.shade[strip] = 0.92
    d = np.hypot(wrapd(XX + 0.5, 48), wrapd(YY + 0.5, 48))
    diff = d < 7
    c.shade[diff] = (0.55 + (np.sin(d * 2.2) > 0) * 0.15)[diff]
    c.shade[d < 1.5] = 0.3
    return c.render(dither=0.3, grain=0.15, seed=263502)


@tex("ceil_hangar", "Hangar Ceiling", "ceiling", "military industrial scifi", "hangar ceiling trusses high bay lamps roof deep", "modern")
def ceil_hangar():
    """Deep roof trusses over a dark hangar, high-bay lamps hanging between them."""
    r = rng(263600)
    c = Canvas("truss")
    c.shade = 0.15 + (fbm(4, 3, 263601) - 0.5) * 0.06
    t = rect(0, 0, 64, 3) | rect(0, 32, 64, 3) | rect(0, 0, 3, 64) | rect(32, 0, 3, 64)
    web = Pen().line([(0, 0), (32, 32)], width=1).line([(32, 0), (0, 32)], width=1).line([(32, 32), (64, 64)], width=1).line([(64, 32), (32, 64)], width=1).mask()
    tw = t | web
    c.shade[tw] = 0.5
    c.shade[tw & ~shift(tw, 1, 0)] += 0.15
    for x, y in ((48, 16), (16, 48)):
        d = np.hypot(wrapd(XX + 0.5, x), wrapd(YY + 0.5, y))
        lamp = d < 4
        c.paint(lamp, "lamp")
        c.shade[lamp] = (1.0 - d / 4 * 0.4)[lamp]
        c.shade[(d >= 4) & (d < 5)] = 0.4
        c.shade[(d >= 5) & (d < 10)] += 0.08
    return c.render(dither=0.35, grain=0.2, seed=263602)


@tex("ceil_reactor", "Reactor Ceiling", "ceiling", "scifi industrial", "reactor ceiling machinery glowing ring vents conduits", "modern")
def ceil_reactor():
    """Heavy machinery overhead around a glowing ring vent, conduits running out from it."""
    r = rng(263700)
    c = Canvas("scifi_dark")
    pid, lx, ly, face = panel_grid(c, 32, 32, 0.1, 0.06, 263701)
    c.shade -= 0.1
    d = np.hypot(wrapd(XX + 0.5, 32), wrapd(YY + 0.5, 32))
    ring = (d > 9) & (d < 13)
    c.paint(ring, "glow_blue")
    c.shade[ring] = (0.7 + np.cos(np.arctan2(wrapd(YY + 0.5, 32), wrapd(XX + 0.5, 32)) * 8) * 0.15)[ring]
    hub = d < 7
    c.paint(hub, "steel_plate")
    c.shade[hub] = (0.55 - d * 0.03)[hub]
    for k in range(4):
        a = k * math.pi / 2 + math.pi / 4
        cm = Pen().line([(32 + math.cos(a) * 14, 32 + math.sin(a) * 14), (32 + math.cos(a) * 44, 32 + math.sin(a) * 44)], width=3).mask()
        c.paint(cm, "conduit_wall")
        c.shade[cm] = 0.5
        c.shade += emboss(cm, 0.1, 0.1, 0.2) * ~cm
    return c.render(dither=0.35, grain=0.2, seed=263702)


@tex("ceil_cryo", "Cryo Ceiling", "ceiling", "scifi horror", "cryo ceiling frost ice icicles frozen cold panels blue", "modern")
def ceil_cryo():
    """Frosted ceiling panels furred with ice, icicle tips and a cold blue light."""
    r = rng(263800)
    c = Canvas("cryo_ice")
    pid, lx, ly, face = panel_grid(c, 32, 32, 0.3, 0.06, 263801)
    fr = fbm(4, 4, 263802)
    c.shade += (fr - 0.5) * 0.2
    rime = (white(263803) < 0.25) & (fr > 0.45)
    c.shade[rime] += 0.2
    lt = rect(6, 6, 20, 4)
    c.paint(lt, "glow_cyan")
    c.shade[lt] = 0.85
    for _ in range(10):
        x, y = int(r.integers(0, S)), int(r.integers(0, S))
        tip = disc(x, y, 1.5)
        c.shade[tip] = 0.95
        c.shade[shift(tip, 1, 1) & ~tip] -= 0.15
    return c.render(dither=0.35, grain=0.2, seed=263804)


@tex("ceil_alien", "Alien Ceiling", "ceiling", "scifi horror fantasy", "alien ceiling organic ribs membrane resin hive", "modern")
def ceil_alien():
    """Organic ribs arching overhead with taut membranes stretched between them."""
    r = rng(263900)
    c = Canvas("membrane2")
    c.shade = 0.35 + (fbm(4, 3, 263901) - 0.5) * 0.2
    vein = np.abs(np.sin(fbm(5, 3, 263902) * 25)) < 0.15
    c.shade[vein] -= 0.12
    for y0 in (6, 38):
        rib = np.abs(wrapd(YY + 0.5, y0 + np.sin(2 * np.pi * XX / S) * 3)) < 4
        c.paint(rib, "alien_rib")
        t = wrapd(YY + 0.5, y0 + np.sin(2 * np.pi * XX / S) * 3) / 4
        c.shade[rib] = cyl(t)[rib]
        nub = rib & ((XX % 8) == 3) & (np.abs(t) < 0.3)
        c.shade[nub] += 0.15
        c.shade += emboss(rib, 0, 0, 0.25, 2) * ~rib
    drip = (white(263903) < 0.01)
    c.paint(dilate(drip), "slime")
    c.shade[dilate(drip)] = 0.7
    return c.render(dither=0.4, grain=0.25, seed=263904)


@tex("ceil_garage", "Garage Ceiling", "ceiling", "urban industrial", "parking garage ceiling concrete beams fluorescent tube pipe", "modern")
def ceil_garage():
    """A bare concrete slab between deep beams, a fluorescent tube and a sprinkler pipe."""
    r = rng(264000)
    c = Canvas("garage_conc")
    plain_noise(c, 264001, 0.48, 0.15, 0.08)
    beam = (YY % 32) < 8
    c.shade[beam] += 0.1
    c.shade[(YY % 32) == 8] -= 0.2
    c.shade[(YY % 32) == 0] += 0.08
    tube = rect(10, 18, 22, 3)
    c.paint(tube, "tube")
    c.shade[tube] = (0.9 - (YY == 20) * 0.2)[tube]
    c.shade[rect(8, 17, 26, 5) & ~tube] = 0.4
    pipe = rect(0, 26, 64, 2)
    c.paint(pipe, "pipe_red")
    c.shade[pipe] = (0.6 - (YY == 27) * 0.2)[pipe]
    st = np.zeros((S, S))
    for x in r.integers(0, S, 4):
        streak(st, r, x, 8, r.integers(6, 20), width=2, strength=0.6, wander=0.1)
    c.shade -= st * 0.1
    return c.render(dither=0.35, grain=0.25, seed=264002)


# ---------------------------------------------------------------------------
# Traversal and architectural pieces: walkways, bridges, fences, stairs, columns
# ---------------------------------------------------------------------------

PAL.update({
    "plank_grey":   ramp("2a2824 3e3a34 524d45 666057 7a7468 8c8678", 7),
    "plank_tar":    ramp("140f0a 211a12 2e251a 3c3022 4a3c2a", 5),
    "deep_water":   ramp("040a10 08141e 0e1e2c 16293a", 4),
    "void_dark":    ramp("020203 060608 0c0c10", 3),
    "scaffold":     ramp("3a3e42 565c62 767c82 9aa0a6 bcc2c6", 5),
    "scaf_board":   ramp("4a3418 664a24 826032 9a7840", 5),
    "girder":       ramp("3a1410 5a2018 7a2e20 98402a b0563a", 6),
    "fence_wire":   ramp("5a5e60 7e8284 a2a6a8 c4c8ca", 4),
    "fence_sky":    ramp("4a5a6a 5e7080 74889a 8aa0b2", 4),
    "fence_wood":   ramp("3a2a1a 54402a 6e563a 86704c 9c8660", 6),
    "tyre":         ramp("0e0e0e 1a1a1a 262626 343434", 4),
    "railing":      ramp("2a3a2a 3a503a 4e684e 648064", 4),
    "gabion_wire":  ramp("6a6e70 8e9294 b2b6b8", 3),
    "tunnel":       ramp("2a2a28 3a3a36 4c4c46 5e5e56 707068", 6),
    "cable_tray":   ramp("3a3e40 565a5c 72767a 8e9296", 4),
    "column":       ramp("6a665c 868074 a09a8c b8b2a2 ccc6b6 dcd8ca", 7),
    "riser_paint":  ramp("3a3a36 52524c 6a6a62 828278", 4),
})


@tex("floor_catwalk", "Catwalk", "floor", "industrial scifi military", "catwalk grating walkway steel narrow mesh drop", "traversal")
def floor_catwalk():
    """A steel grating walkway: open mesh over a dark drop, solid stringers along both sides."""
    r = rng(270100)
    c = Canvas("void_dark")
    c.shade = 0.4 + (fbm(4, 3, 270101) - 0.5) * 0.2
    mesh = (XX % 4 == 0) | (YY % 4 == 0)
    c.paint(mesh, "steel_plate")
    c.shade[mesh] = (0.5 + (XX % 4 == 0) * (YY % 4 != 0) * 0.08 - (YY % 4 == 0) * 0.04)[mesh]
    c.shade[~mesh & shift(mesh, 1, 1)] = 0.15
    side = (XX < 6) | (XX >= 58)
    c.paint(side, "steel_plate")
    c.shade[side] = (0.5 + (XX == 0) * 0.15 + (XX == 58) * 0.15 - (XX == 5) * 0.2 - (XX == 63) * 0.2)[side]
    for y in (8, 40):
        for x in (2, 61):
            stamp(c.shade, x, y, BOLT_HEAD, BOLT_SHADOW)
    edge = (XX == 6) | (XX == 57)
    c.paint(edge, "hz_yellow")
    c.shade[edge] = 0.6
    scratches(c, r, 8, 0.08, mask=side)
    return c.render(dither=0.35, grain=0.2, seed=270102)


@tex("floor_boardwalk", "Boardwalk", "floor", "nature hunting horror urban", "boardwalk planks wood walkway swamp beach weathered gaps", "traversal")
def floor_boardwalk():
    """Weathered grey boards across a walkway, dark water glinting through the gaps."""
    r = rng(270200)
    c = Canvas("deep_water")
    c.shade = 0.5 + (fbm(4, 3, 270201) - 0.5) * 0.3
    bd = (YY % 8) < 7
    c.paint(bd, "plank_grey")
    row = YY // 8
    tone = r.normal(0, 0.06, 8)
    off = r.integers(0, S, 8)
    g = wood_grain(270202, YY, 30, 7.0)
    butt = bd & (((XX + off[row % 8]) % 64) == 0)
    c.shade[bd] = (0.5 + tone[row % 8] + (g - 0.5) * 0.15 + (YY % 8 == 0) * 0.1 - (YY % 8 == 6) * 0.1)[bd]
    c.shade[butt] = 0.1
    for x0 in (10, 42):
        nails = bd & (np.abs(XX - x0) < 1) & ((YY % 8 == 2) | (YY % 8 == 4))
        c.shade[nails] = 0.25
    c.shade[~bd & (white(270203) < 0.2)] += 0.3
    grime(c, 270204, 0.55, 0.25)
    return c.render(dither=0.4, grain=0.25, seed=270205)


@tex("floor_dock", "Dock Planks", "floor", "urban nature military ancient", "dock pier planks tarred wood harbour cleat rope wharf", "traversal")
def floor_dock():
    """Heavy tarred dock timbers with iron spikes, a mooring cleat and a coil of rope."""
    r = rng(270300)
    c = Canvas("plank_tar")
    bd = (XX % 16) < 15
    pid = XX // 16
    tone = r.normal(0, 0.06, 4)
    g = wood_grain(270301, XX, 20, 8.0)
    c.shade = np.where(bd, 0.5 + tone[pid] + (g - 0.5) * 0.15, 0.05)
    c.shade[bd & ((XX % 16) == 0)] += 0.12
    c.shade[bd & ((XX % 16) == 14)] -= 0.12
    sp = bd & ((XX % 16 == 3) | (XX % 16 == 11)) & ((YY % 32 == 4) | (YY % 32 == 20))
    c.paint(sp, "iron_black")
    c.shade[sp] = 0.7
    cleat = rect(20, 40, 12, 3) | rect(24, 37, 4, 8)
    c.paint(cleat, "iron_black")
    c.shade[cleat] = (0.6 - (YY - 37) * 0.03)[cleat]
    c.shade += emboss(cleat, 0.15, 0.1, 0.25, 2) * ~cleat
    d = np.hypot(wrapd(XX + 0.5, 48), wrapd(YY + 0.5, 16))
    coil = (d < 7) & (d > 2) & (np.sin(d * 3.2) > -0.3)
    c.paint(coil, "rope")
    c.shade[coil] = (0.5 + np.sin(d * 3.2) * 0.2)[coil]
    c.shade += emboss(coil, 0.0, 0.0, 0.2) * ~coil
    salt = (fbm(6, 3, 270302) > 0.65) & bd
    c.shade[salt] += 0.08
    return c.render(dither=0.4, grain=0.25, seed=270303)


@tex("floor_rope_bridge", "Rope Bridge", "floor", "nature fantasy ancient hunting", "rope bridge slats planks gaps chasm suspension", "traversal")
def floor_rope_bridge():
    """Rough wooden slats lashed to ropes, a deep drop showing between them."""
    r = rng(270400)
    c = Canvas("void_dark")
    c.shade = 0.3 + (fbm(4, 3, 270401) - 0.5) * 0.2
    sl = (YY % 8) < 5
    row = YY // 8
    jag = r.integers(0, 3, (8, 2))
    lo = jag[row % 8, 0] + 6
    hi = 58 - jag[row % 8, 1]
    slat = sl & (XX >= lo) & (XX <= hi)
    c.paint(slat, "fence_wood")
    g = wood_grain(270402, YY, 26, 7.0)
    c.shade[slat] = (0.45 + r.normal(0, 0.05, 8)[row % 8] + (g - 0.5) * 0.15 + (YY % 8 == 0) * 0.12 - (YY % 8 == 4) * 0.15)[slat]
    c.shade += emboss(slat, 0, 0, 0.25, 2) * ~slat
    rope = (np.abs(XX - 8) < 1.5) | (np.abs(XX - 56) < 1.5)
    c.paint(rope, "rope")
    c.shade[rope] = (0.5 + ((YY + XX) % 3 == 0) * 0.15)[rope]
    lash = sl & ((np.abs(XX - 8) < 3) | (np.abs(XX - 56) < 3)) & (YY % 8 == 2)
    c.paint(lash, "rope")
    c.shade[lash] = 0.7
    return c.render(dither=0.35, grain=0.25, seed=270403)


@tex("floor_ramp", "Ridged Ramp", "floor", "industrial military urban", "ramp loading ridged anti slip metal ribs yellow edge", "traversal")
def floor_ramp():
    """A steel loading ramp with raised anti-slip ribs and yellow painted edges."""
    r = rng(270500)
    c = Canvas("steel_plate")
    c.shade = 0.45 + (fbm(6, 3, 270501) - 0.5) * 0.12
    rib = (YY % 8) < 2
    c.shade[rib] = 0.65
    c.shade[(YY % 8) == 2] = 0.25
    edge = (XX < 4) | (XX >= 60)
    hazard_paint(c, edge, 270502, 8, 0.8)
    scratches(c, r, 14, 0.1)
    return c.render(dither=0.35, grain=0.2, seed=270503)


@tex("wall_scaffold", "Scaffolding", "wall", "urban industrial postapoc", "scaffolding tubes boards clamps building site construction", "traversal")
def wall_scaffold():
    """Steel scaffold tubes and boarded lifts in front of a half-finished block wall."""
    r = rng(270600)
    c = Canvas("cmu")
    bid, face, ux, uy = brick_layout(16, 8, 1, 8, 0)
    c.shade = np.where(face, 0.4 + r.normal(0, 0.04, int(bid.max()) + 1)[bid], 0.25)
    tubes = rect(6, 0, 3, 64) | rect(38, 0, 3, 64) | rect(0, 14, 64, 3) | rect(0, 46, 64, 3)
    br = Pen().line([(8, 17), (39, 46)], width=2).mask()
    tb = tubes | br
    c.paint(tb, "scaffold")
    c.shade[tb] = 0.6
    c.shade[tb & ~shift(tb, 1, 0) & ~shift(tb, 0, 1)] += 0.2
    c.shade += emboss(tb, 0, 0, 0.25, 2) * ~tb
    for y0 in (17, 49):
        bd = rect(0, y0, 64, 4) & ~(rect(6, 0, 3, 64) | rect(38, 0, 3, 64))
        c.paint(bd, "scaf_board")
        c.shade[bd] = (0.55 + (YY == y0) * 0.15 - (YY == y0 + 3) * 0.2 + ((XX % 32) == 20) * -0.3)[bd]
    for x, y in ((7, 15), (39, 15), (7, 47), (39, 47)):
        cl = rect(x - 1, y - 1, 5, 5)
        c.paint(cl, "galv_dull")
        c.shade[cl] = 0.5
        c.shade += emboss(cl, 0.15, 0.1, 0.15) * ~cl
    return c.render(dither=0.35, grain=0.25, seed=270604)


@tex("wall_girder", "Steel Girders", "wall", "industrial urban postapoc", "girders i-beams steel structure bracing rivets red primer", "traversal")
def wall_girder():
    """Red-primed steel I-beams and diagonal bracing, riveted, with darkness behind."""
    r = rng(270700)
    c = Canvas("void_dark")
    c.shade = 0.35 + (fbm(4, 3, 270701) - 0.5) * 0.2
    col = rect(0, 0, 12, 64) | rect(32, 0, 12, 64)
    beam = rect(0, 0, 64, 10) | rect(0, 32, 64, 10)
    brace = Pen().line([(12, 10), (32, 32)], width=4).line([(44, 42), (64, 64)], width=4).mask()
    st = col | beam | brace
    c.paint(st, "girder")
    c.shade[st] = 0.55
    web = (rect(4, 0, 4, 64) | rect(36, 0, 4, 64)) & ~beam
    c.shade[web] = 0.4
    fl = (rect(0, 0, 64, 2) | rect(0, 8, 64, 2) | rect(0, 32, 64, 2) | rect(0, 40, 64, 2))
    c.shade[fl & st] += 0.12
    c.shade += emboss(st, 0.1, 0.1, 0.3, 2) * ~st
    for y in range(3, 64, 6):
        for x in (1, 10, 33, 42):
            if not beam[y, x]:
                stamp(c.shade, x, y, RIVET_HEAD, RIVET_SHADOW)
    chip_paint(c, st, 270702, 0.84)
    return c.render(dither=0.35, grain=0.25, seed=270703)


@tex("wall_ladder", "Wall Ladder", "wall", "industrial military urban scifi", "ladder rungs steel wall climb maintenance", "traversal")
def wall_ladder():
    """Steel ladder rungs fixed to a concrete wall on stand-off brackets."""
    r = rng(270800)
    c = Canvas("concrete")
    plain_concrete(c, r, 270801)
    rails = rect(20, 0, 3, 64) | rect(41, 0, 3, 64)
    rungs = (YY % 8 < 2) & (XX >= 20) & (XX < 44)
    lad = rails | rungs
    c.paint(lad, "galv_dull")
    c.shade[lad] = 0.6
    c.shade[lad & ~shift(lad, 1, 0)] += 0.2
    c.shade[rungs & (YY % 8 == 1)] -= 0.15
    c.shade += emboss(lad, 0, 0, 0.3, 3) * ~lad
    for y in (12, 44):
        bk = rect(17, y, 3, 3) | rect(44, y, 3, 3)
        c.paint(bk, "galv_dull")
        c.shade[bk] = 0.45
    st = np.zeros((S, S))
    for x in (21, 42):
        streak(st, r, x, 0, 64, width=1, strength=0.6, wander=0.0)
    c.shade -= st * 0.08 * ~lad
    return c.render(dither=0.4, grain=0.25, seed=270802)


@tex("wall_fence_chain", "Chain-link Fence", "wall", "urban military postapoc industrial", "fence chain link wire mesh posts sky perimeter", "traversal")
def wall_fence_chain():
    """Chain-link mesh between galvanised posts, a grey sky and distant trees behind."""
    r = rng(270900)
    c = Canvas("fence_sky")
    c.shade = 0.5 - YY / S * 0.0 + (fbm(3, 3, 270901) - 0.5) * 0.2
    tree = (YY > 38 + (fbm(8, 3, 270902) - 0.5) * 12)
    c.paint(tree, "foliage")
    c.shade[tree] = (0.3 + (fbm(10, 2, 270903) - 0.5) * 0.2)[tree]
    d1 = (XX + YY) % 6 == 0
    d2 = (XX - YY) % 6 == 0
    mesh = d1 | d2
    c.paint(mesh, "fence_wire")
    c.shade[mesh] = np.where(d1 & d2, 0.85, 0.55)[mesh]
    post = rect(30, 0, 4, 64)
    rail = rect(0, 2, 64, 2)
    pr = post | rail
    c.paint(pr, "galv_dull")
    c.shade[pr] = (0.55 + (XX == 30) * 0.2 - (XX == 33) * 0.2)[pr]
    for y in (14, 30, 46, 60):
        tie = rect(29, y, 6, 1)
        c.paint(tie, "fence_wire")
        c.shade[tie] = 0.8
    return c.render(dither=0.3, grain=0.2, seed=270904)


@tex("wall_fence_wood", "Wooden Fence", "wall", "urban nature hunting horror", "fence wooden boards rails garden yard weathered", "traversal")
def wall_fence_wood():
    """A weathered board fence: overlapping upright boards on two rails, one board missing."""
    r = rng(271000)
    c = Canvas("fence_wood")
    bx = XX // 8
    lx = XX % 8
    tone = r.normal(0, 0.06, 8)
    g = wood_grain(271001, XX, 20, 8.0)
    c.shade = 0.5 + tone[bx] + (g - 0.5) * 0.15 + (lx == 0) * 0.12 - (lx == 7) * 0.18
    for y0 in (10, 48):
        rl = rect(0, y0, 64, 5)
        c.shade[rl] -= 0.06
        c.shade[rl & (YY == y0)] += 0.05
        nails = rl & ((lx == 2) | (lx == 5)) & (YY == y0 + 2)
        c.shade[nails] = 0.15
    gap = (bx == 5) & (YY > 16) & (YY < 46)
    c.paint(gap, "foliage")
    c.shade[gap] = (0.25 + (fbm(10, 2, 271002) - 0.5) * 0.2)[gap]
    c.shade += emboss(~gap, 0, 0, 0.2) * gap
    moss = (YY > 54) & (fbm(6, 3, 271003) > 0.55)
    c.paint(moss, "moss")
    grime(c, 271004, 0.55, 0.25)
    return c.render(dither=0.4, grain=0.25, seed=271005)


@tex("wall_barricade", "Barricade", "wall", "postapoc military horror urban", "barricade boards sheet metal tyres sandbags junk pile", "traversal")
def wall_barricade():
    """A heaped barricade: sandbags, a tyre, corrugated sheets and boards nailed across."""
    r = rng(271100)
    c = Canvas("void_dark", 0.3)
    sh = rect(0, 0, 64, 40)
    c.paint(sh, "galv_dull")
    c.shade[sh] = (0.45 + np.sin(2 * np.pi * XX / 8) * 0.12 + (fbm(6, 3, 271101) - 0.5) * 0.15)[sh]
    rs = sh & (fbm(5, 3, 271102) > 0.55)
    c.paint(rs, "rust")
    bags = YY >= 40
    bid, face, ux, uy = brick_layout(16, 8, 1, 8, 0)
    bg = bags & face
    c.paint(bg, "sandbag")
    t = (uy + 0.5) / 7 * 2 - 1
    c.shade[bg] = (cyl(t) * 0.75 + 0.1 + (white(271103) - 0.5) * 0.1)[bg]
    c.shade[bags & ~face] = 0.15
    d = np.hypot(wrapd(XX + 0.5, 46), wrapd(YY + 0.5, 30))
    ty = (d < 11) & (d > 5)
    c.paint(ty, "tyre")
    c.shade[ty] = (0.45 + np.cos(np.arctan2(wrapd(YY + 0.5, 30), wrapd(XX + 0.5, 46)) + 2.3) * 0.15)[ty]
    c.shade[d <= 5] = 0.08
    c.shade += emboss(ty, 0, 0, 0.25, 2) * ~ty
    for (x0, y0, x1, y1) in ((0, 8, 40, 20), (4, 28, 34, 22)):
        bd = Pen().line([(x0, y0), (x1, y1)], width=4).mask()
        c.paint(bd, "fence_wood")
        c.shade[bd] = 0.55
        c.shade += emboss(bd, 0.12, 0.1, 0.25, 2) * ~bd
    return c.render(dither=0.4, grain=0.25, seed=271104)


@tex("wall_railing", "Balcony Railing", "wall", "urban industrial horror", "railing balcony balustrade bars drop void observation", "traversal")
def wall_railing():
    """Green-painted railing bars against an open drop, a handrail across the top."""
    r = rng(271200)
    c = Canvas("void_dark")
    c.shade = 0.35 + (YY / S) * -0.25 + (fbm(3, 3, 271201) - 0.5) * 0.2
    bars = (XX % 8) < 2
    rl = rect(0, 4, 64, 4) | rect(0, 56, 64, 3)
    m = bars | rl
    c.paint(m, "railing")
    c.shade[m] = (0.55 + (XX % 8 == 0) * 0.15 * bars)[m]
    c.shade[rl & (YY == 4)] = 0.85
    c.shade[rl & (YY == 7)] = 0.3
    chip_paint(c, m, 271202, 0.84)
    return c.render(dither=0.35, grain=0.2, seed=271203)


@tex("wall_gabion", "Gabion Wall", "wall", "military urban nature industrial", "gabion wire cages stones retaining wall embankment", "traversal")
def wall_gabion():
    """Wire mesh cages packed with grey stones, stacked into a retaining wall."""
    r = rng(271300)
    c = Canvas("void_dark", 0.15)
    pebbles(c, r, 150, 2.6, 4.6, "gravel")
    pebbles(c, r, 90, 2.0, 3.4, "scree")
    grid = ((XX % 8 == 0) | (YY % 8 == 0)) & (white(271302) < 0.85)
    c.paint(grid, "gabion_wire")
    c.shade[grid] = 0.35
    cage = (XX % 32 < 1) | (YY % 32 < 1)
    c.paint(cage, "gabion_wire")
    c.shade[cage] = 0.8
    c.shade[shift(cage, 1, 1) & ~cage] -= 0.15
    return c.render(dither=0.35, grain=0.25, seed=271301)


@tex("wall_tunnel", "Service Tunnel", "wall", "industrial urban military scifi", "tunnel service cables trays pipes concrete utility", "traversal")
def wall_tunnel():
    """A concrete service tunnel wall lined with cable trays and a pair of pipes."""
    r = rng(271400)
    c = Canvas("tunnel")
    plain_noise(c, 271401, 0.5, 0.2, 0.08)
    c.shade[(XX % 32 == 0)] -= 0.12
    for y0 in (8, 22):
        tray = rect(0, y0, 64, 6)
        c.paint(tray, "cable_tray")
        c.shade[tray] = (0.45 + (YY == y0) * 0.25 + ((XX % 4) == 0) * -0.05)[tray]
        cab = rect(0, y0 + 1, 64, 4) & (((XX + YY) % 5) > 1)
        c.paint(cab, "cable")
        c.shade[cab] = (0.45 + (YY == y0 + 1) * 0.2)[cab]
        c.shade += emboss(tray, 0, 0, 0.25, 2) * ~tray
    for y0, name in ((40, "pipe_yellow"), (50, "pipe_red")):
        pp = rect(0, y0, 64, 6)
        c.paint(pp, name)
        t = (YY - y0 + 0.5) / 6 * 2 - 1
        c.shade[pp] = cyl(t)[pp]
        c.shade += emboss(pp, 0, 0, 0.25, 2) * ~pp
        for x in (12, 44):
            cl = rect(x, y0 - 1, 2, 8)
            c.paint(cl, "galv_dull")
            c.shade[cl] = 0.55
    st = np.zeros((S, S))
    for x in r.integers(0, S, 4):
        streak(st, r, x, 30, r.integers(6, 16), width=1, strength=0.6, wander=0.1)
    c.shade -= st * 0.1
    return c.render(dither=0.35, grain=0.25, seed=271402)


@tex("wall_column", "Fluted Column", "wall", "ancient fantasy medieval urban", "column pillar fluted stone classical temple", "traversal")
def wall_column():
    """Pale stone column shafts with deep flutes, standing side by side."""
    r = rng(271500)
    c = Canvas("column")
    lx = XX % 32
    t = (lx + 0.5) / 32 * 2 - 1
    base = cyl(t)
    flute = np.cos(2 * np.pi * lx / 4)
    c.shade = base * 0.8 + 0.1 + flute * 0.08 * np.sqrt(np.clip(1 - t * t, 0, 1)) + (fbm(8, 3, 271501, aspect=(1, 0.3)) - 0.5) * 0.08
    c.shade[(lx == 0) | (lx == 31)] = 0.15
    grime(c, 271502, 0.55, 0.2)
    return c.render(dither=0.35, grain=0.2, seed=271503)


@tex("wall_arch", "Stone Arcade", "wall", "ancient medieval fantasy", "arch arcade stone arches blind archway columns", "traversal")
def wall_arch():
    """A blind arcade: round stone arches on short columns, shadowed recesses within."""
    r = rng(271600)
    c = Canvas("mortar_dark")
    bid, ux, uy, bw, bh, n = course_layout(r, [8] * 8, [16, 24])
    face, ed = block_faces(ux, uy, bw, bh, 1)
    c.paint(face, "limestone")
    dress_stone(c, r, 271601, bid, n, face, ed, base=0.6, bevel=1.5, tone=0.05, rough=0.2, chip=0.4)
    for cx in (16, 48):
        d = np.hypot(wrapd(XX + 0.5, cx), YY + 0.5 - 24)
        rec = ((d < 11) & (YY < 24)) | ((np.abs(wrapd(XX + 0.5, cx)) < 11) & (YY >= 24) & (YY < 60))
        c.paint(rec, "limestone")
        c.shade[rec] = (0.22 + (YY - 13) * 0.004 - (wrapd(XX + 0.5, cx) < -8) * 0.06)[rec]
        vous = (d >= 11) & (d < 15) & (YY < 24)
        a = np.arctan2(YY + 0.5 - 24, wrapd(XX + 0.5, cx))
        c.paint(vous, "limestone")
        c.shade[vous] = (0.62 + (np.abs(np.sin(a * 6)) < 0.12) * -0.25)[vous]
        c.shade += emboss(vous, 0.1, 0.12, 0.0)
    for x in (0, 32):
        col = rect(x - 2, 24, 5, 36)
        cap = rect(x - 3, 22, 7, 3)
        c.paint(col | cap, "column")
        c.shade[col] = (0.55 + (np.abs(wrapd(XX + 0.5, x)) < 1) * 0.15)[col]
        c.shade[cap] = 0.7
    sill = rect(0, 60, 64, 4)
    c.paint(sill, "limestone")
    c.shade[sill] = (0.6 + (YY == 60) * 0.15)[sill]
    return c.render(dither=0.35, grain=0.25, seed=271602)


@tex("trim_stairs_stone", "Stone Steps", "trim", "medieval ancient fantasy horror", "stairs steps stone worn nosing riser", "traversal")
def trim_stairs_stone():
    """Stone steps: a rounded, worn nosing and a weathered riser below it."""
    r = rng(271700)
    c = Canvas("limestone")
    plain_noise(c, 271701, 0.5, 0.2, 0.1)
    prof = (0.88, 0.78, 0.7, 0.64, 0.58, 0.5, 0.4, 0.22)
    for i, v in enumerate(prof):
        c.shade[i, :] = v + (fbm(8, 2, 271702)[i, :] - 0.5) * 0.15
    worn = (YY < 3) & (np.abs(wrapd(XX + 0.5, 32)) < 14)
    c.shade[worn] -= 0.12
    c.shade[8, :] -= 0.2
    joint = (XX % 32 == 0) & (YY > 8)
    c.shade[joint] = 0.2
    chips = (YY < 2) & (white(271703) < 0.1)
    c.shade[chips] -= 0.3
    moss = (YY > 50) & (fbm(6, 3, 271704) > 0.6)
    c.paint(moss, "moss")
    return c.render(dither=0.4, grain=0.3, seed=271705)


@tex("trim_stairs_metal", "Metal Stair Treads", "trim", "industrial military scifi", "stairs metal treads diamond plate nosing perforated riser", "traversal")
def trim_stairs_metal():
    """Steel stair treads: a diamond-plate nosing with a yellow edge over a perforated riser."""
    r = rng(271800)
    c = Canvas("steel_plate")
    c.shade = 0.45 + (fbm(6, 3, 271801) - 0.5) * 0.1
    nose = YY < 10
    dia = nose & ((((XX + YY * 2) % 8) == 0) | (((XX - YY * 2) % 8) == 0))
    c.shade[nose] = (0.6 - YY * 0.02)[nose]
    c.shade[dia] += 0.15
    edge = YY < 3
    hazard_paint(c, edge, 271802, 8, 0.85)
    c.shade[10, :] = 0.15
    holes = (YY > 14) & (((XX + 2) % 6) < 2) & (((YY + 1) % 6) < 2)
    c.shade[holes] = 0.08
    scratches(c, r, 10, 0.1)
    return c.render(dither=0.35, grain=0.2, seed=271803)


@tex("trim_stairs_wood", "Wooden Stairs", "trim", "urban horror medieval hunting", "stairs wooden treads nosing riser boards old house", "traversal")
def trim_stairs_wood():
    """Old wooden stairs: a worn oak tread nosing over a riser of darker boards, scuffed by boots."""
    r = rng(271900)
    c = Canvas("walnut")
    # The riser: two boards with horizontal grain, a seam between them and butt joints.
    g2 = wood_grain(271905, YY, 24, 6.0)
    board = np.where(YY < 36, 0, 1)
    c.shade = 0.5 + (g2 - 0.5) * 0.22 + board * 0.04 + (fbm(4, 3, 271906) - 0.5) * 0.08
    c.shade[35, :] = 0.18
    c.shade[63, :] = 0.2
    butt = ((XX == 21) & (YY > 9) & (YY < 35)) | ((XX == 47) & (YY > 35))
    c.shade[butt] = 0.2
    nails = ((XX % 32 == 4) | (XX % 32 == 27)) & ((YY == 14) | (YY == 40) | (YY == 58))
    c.shade[nails] = 0.12
    nose = YY < 9
    c.paint(nose, "oak")
    g = wood_grain(271902, YY, 24, 7.0)
    prof = np.array((0.85, 0.75, 0.68, 0.64, 0.6, 0.56, 0.5, 0.42, 0.25))
    c.shade[nose] = (prof[np.clip(YY, 0, 8)] + (g - 0.5) * 0.1)[nose]
    worn = (YY < 4) & (np.abs(wrapd(XX + 0.5, 32)) < 12)
    c.shade[worn] += 0.08
    c.shade[9, :] = 0.15
    scuffs(c, r, 16, 12, 40, 0.2)
    return c.render(dither=0.35, grain=0.25, seed=271904)


# ===========================================================================
# Floor and ceiling library (the owner's list of 2026-12-06), part A: floors
# made of concrete, stone, tile and wood. Only new ids; older PNGs stay the same.
# ===========================================================================

PAL.update({
    "conc_polish": ramp("383a3a 50534f 686b66 80837d 989a93 aeafa7 bebfb6", 9),
    "travertine":  ramp("5e523e 7a6c54 96886c ae9f84 c2b498 d0c4a8", 8),
    "porcelain":   ramp("3e4042 56595b 6e7174 868a8c 9c9fa0 aeb0b0", 8),
    "quarry":      ramp("3e1a10 5a2616 76341e 924428 a8562f ba6a3e", 8),
    "slip_yellow": ramp("6a5222 8a6c30 a88a42 c2a458 d2b86c", 6),
    "turquoise":   ramp("0e3a3a 145250 1e6c68 2c8a82 44a49a 62bab0", 7),
    "tz_matrix":   ramp("6a665c 868276 a29d90 b8b3a5 c8c3b4 d2cdbe", 8),
    "tz_red":      ramp("4a1e18 6a2c22 8a4030 a4553e", 4),
    "tz_green":    ramp("1e3226 2c4634 3e5e46 52765a", 4),
    "tz_black":    ramp("141416 202024 2e2e33 3e3e44", 4),
    "pine":        ramp("4a3418 684a24 886834 a6844a bc9c5e cfb274 dcc488", 9),
    "floor_paint": ramp("2a3438 3a4850 4c5e68 5e727c 70868e 849a9e", 8),
    "teak":        ramp("3a2a16 54401f 6e5629 886c36 a08244 b49854", 8),
    "caulk":       ramp("0e0e10 18181c 222228 2e2e34", 4),
    "laminate":    ramp("4a3a2c 62503e 7a6650 927c62 a69072 b6a080", 8),
    "tatami":      ramp("4a4a26 62623a 7a7a4c 92905c a8a46e b8b47e", 8),
    "tatami_edge": ramp("101418 1a2028 262e38 343e4a", 4),
    "bamboo_fl":   ramp("5a4420 7a5e2e 98783e b4924e c8a860 d6ba74", 8),
})


def fc_planks(c, r, seed, h=8, k=26, turb=8.0, tone=0.07, base=0.55):
    """Floorboards laid across: rows h px deep, two butt joints per row, grain along each board.
    Returns (board id, gap mask, butt-joint mask, row, y inside the row)."""
    rows = S // h
    row, ly = YY // h, YY % h
    gap = ly == h - 1
    p1 = r.integers(0, S, rows)
    p2 = (p1 + r.integers(22, 42, rows)) % S
    seg = (((XX - p1[row]) % S) < ((p2[row] - p1[row]) % S)).astype(int)
    sid = row * 2 + seg
    t = r.normal(0, tone, rows * 2)
    ph = r.uniform(0, 2 * np.pi, rows * 2)
    g = wood_grain(seed, YY, k, turb, ph[sid])
    c.shade = base + t[sid] + (g - 0.5) * 0.14 + (fbm(8, 3, seed + 1, aspect=(0.25, 4)) - 0.5) * 0.12
    c.shade[ly == 0] += 0.07
    c.shade[ly == h - 2] -= 0.07
    butt = ((XX == p1[row]) | (XX == p2[row])) & ~gap
    c.shade[butt] = 0.14
    c.shade[shift(butt, 0, 1) & ~gap] += 0.07
    c.shade[gap] = 0.12
    return sid, gap, butt, row, ly


def fc_sheen(c, amount=0.1, power=6, phase=0.6):
    """A soft diagonal reflection band (tiles: it repeats every 64 px)."""
    c.shade += np.clip(np.sin(2 * np.pi * (XX + YY) / S + phase), 0, 1) ** power * amount


@tex("floor_concrete_polished", "Polished Concrete", "floor", "urban industrial scifi",
     "concrete polished smooth glossy sealed ground grey showroom warehouse clean new", "fc_floors")
def floor_concrete_polished():
    """Ground and sealed concrete: cloudy trowel mottling, cut aggregate flecks and a soft sheen."""
    r = rng(300100)
    c = Canvas("conc_polish")
    c.shade = 0.56 + (fbm(2, 5, 300101) - 0.5) * 0.14 + (fbm(16, 2, 300102) - 0.5) * 0.04
    agg = fbm(22, 2, 300103) > 0.72
    c.shade[agg] += (white(300104)[agg] - 0.5) * 0.3
    fc_sheen(c, 0.09)
    scratches(c, r, 8, 0.05, 4, 12)
    return c.render(dither=0.3, grain=0.12, seed=300105)


@tex("floor_concrete_rough", "Rough Concrete", "floor", "industrial urban military postapoc",
     "concrete rough broom finish pitted aggregate grey cement unfinished basement garage", "fc_floors")
def floor_concrete_rough():
    """Unfinished concrete: broom-dragged ridges, pits and stones of the aggregate showing."""
    r = rng(300200)
    c = Canvas("concrete")
    c.shade = 0.5 + (fbm(4, 3, 300201) - 0.5) * 0.2 + (fbm(16, 2, 300202, aspect=(0.25, 4)) - 0.5) * 0.18
    specks(c, 300203, 0.09, 0.2)
    pebbles(c, r, 26, 0.7, 1.4, "gravel")
    grime(c, 300204, 0.6, 0.25)
    return c.render(dither=0.45, grain=0.3, seed=300205)


@tex("floor_concrete_damp", "Damp Basement Concrete", "floor", "urban horror industrial",
     "concrete basement damp wet water damaged stained efflorescence cellar leak puddle", "fc_floors")
def floor_concrete_damp():
    """A cellar slab: dark wet patches ringed with white salts, a seeping crack and a shallow puddle."""
    r = rng(300300)
    c = Canvas("concrete")
    plain_noise(c, 300301, 0.5, 0.18, 0.07)
    f = fbm(3, 4, 300302)
    c.shade -= np.clip(f - 0.45, 0, 1) * 0.6
    salt = (np.abs(f - 0.5) < 0.012) & (white(300303) < 0.7)
    c.paint(salt, "efflor")
    c.shade[salt] = (0.5 + (white(300304) - 0.5) * 0.2)[salt]
    m = crack(r, 6, 40, 60, -0.35, 0.35, 0.05)
    draw_crack(c, m, 0.3, 0.05)
    c.shade[dilate(m) & ~m] -= 0.08
    puddles(c, 300305, 0.035)
    specks(c, 300306, 0.04, 0.12)
    return c.render(dither=0.4, grain=0.25, seed=300307)


@tex("floor_concrete_rebar", "Broken Concrete and Rebar", "floor", "industrial military postapoc horror urban",
     "concrete broken damaged hole rebar reinforced spalled rubble collapsed exposed", "fc_floors")
def floor_concrete_rebar():
    """A slab smashed through: a ragged hole into the dark, the rusty rebar grid across it, rubble and cracks."""
    r = rng(300400)
    c = Canvas("concrete")
    plain_noise(c, 300401, 0.52, 0.2, 0.08)
    hole = ragged(r, 32, 32, 14, 11, n=22, jag=0.45)
    lip = dilate(dilate(hole)) & ~hole
    c.paint(hole, "void_dark")
    c.shade[hole] = (0.12 + fbm(6, 2, 300402) * 0.15)[hole]
    c.shade += emboss(~hole, 0.0, 0.0, cast=0.25) * hole
    bars = hole & (((XX % 10) == 3) | ((YY % 10) == 7))
    c.paint(bars, "rebar")
    c.shade[bars] = (0.5 + (white(300403) - 0.5) * 0.2)[bars]
    c.shade[bars & ((XX % 10) == 3) & ((YY % 10) == 7)] += 0.15
    c.shade[lip] -= 0.12
    for _ in range(6):
        a = r.uniform(0, 2 * math.pi)
        m = crack(r, 32 + math.cos(a) * 14, 32 + math.sin(a) * 11, int(r.integers(8, 18)), a, 0.4, 0.06)
        draw_crack(c, m & ~hole, 0.28, 0.05)
    pebbles(c, r, 12, 1.0, 2.6, "concrete")
    specks(c, 300404, 0.05, 0.15)
    return c.render(dither=0.4, grain=0.3, seed=300405)


@tex("floor_stone_large", "Large Stone Tiles", "floor", "urban medieval ancient fantasy",
     "stone tiles large square limestone honed slab lobby hall pale", "fc_floors")
def floor_stone_large():
    """Big honed limestone squares with hairline joints, fossil flecks and slab-to-slab tone changes."""
    r = rng(300500)
    c = Canvas("limestone")
    tid, ux, uy = grid_layout(32, 32)
    face = (ux > 0) & (uy > 0)
    t = r.normal(0, 0.05, int(tid.max()) + 1)
    c.shade = np.where(face, 0.62 + t[tid] + (fbm(6, 3, 300501) - 0.5) * 0.12, 0.28)
    c.shade[face & ((ux == 1) | (uy == 1))] += 0.05
    c.shade[face & ((ux == 31) | (uy == 31))] -= 0.06
    specks(c, 300502, 0.025, 0.14, face)
    c.shade[face & (fbm(16, 2, 300503) > 0.78)] += 0.06
    c.shade += np.clip(fbm(2, 3, 300504) - 0.55, 0, 1) * 0.12 * face
    return c.render(dither=0.35, grain=0.2, seed=300505)


@tex("floor_stone_small", "Small Stone Tiles", "floor", "urban medieval ancient fantasy",
     "stone tiles small square travertine tumbled warm beige pitted kitchen courtyard", "fc_floors")
def floor_stone_small():
    """Small tumbled travertine squares: rounded chipped edges, pitted faces, warm tones changing tile to tile."""
    r = rng(300600)
    c = Canvas("travertine")
    tid, ux, uy = grid_layout(16, 16)
    face, ed = block_faces(ux, uy, 16, 16, mortar=1)
    fc = dress_stone(c, r, 300601, tid, int(tid.max()) + 1, face, ed, base=0.6, bevel=2.0, tone=0.09,
                     rough=0.2, chip=0.8, k=0.9, joint=0.32)
    specks(c, 300602, 0.05, 0.22, fc)
    c.paint(~face, "mortar_sand")
    return c.render(dither=0.35, grain=0.25, seed=300603)


@tex("floor_tile_black", "Black Ceramic Tiles", "floor", "urban horror",
     "tile ceramic black glossy glazed bathroom kitchen grout dark", "fc_floors")
def floor_tile_black():
    """Glossy black ceramic squares in pale grout, a bright reflection on each and a few chipped corners."""
    r = rng(300700)
    c = Canvas("tile_black")
    tid, ux, uy = grid_layout(16, 16)
    face = glaze_tiles(c, tid, ux, uy, 16, 16, 300701, grout=1, tone=0.04, base=0.45, sheen=0.16)
    c.paint(~face, "grout")
    c.shade[~face] = (0.6 + (fbm(16, 2, 300702) - 0.5) * 0.2)[~face]
    for _ in range(4):
        x, y = int(r.integers(0, 4)) * 16 + 14, int(r.integers(0, 4)) * 16 + 14
        chip = disc(x, y, 1.6) & face
        c.paint(chip, "grout")
        c.shade[chip] = 0.45
    return c.render(dither=0.3, grain=0.15, seed=300703)


@tex("floor_tile_grey", "Large Grey Porcelain Tiles", "floor", "urban scifi industrial",
     "tile porcelain grey large square rectangular modern matte office lobby", "fc_floors")
def floor_tile_grey():
    """Large grey porcelain squares laid half-offset, matte and faintly speckled, thin dark joints."""
    c = Canvas("porcelain")
    tid, ux, uy = grid_layout(32, 32, stagger=16)
    face = glaze_tiles(c, tid, ux, uy, 32, 32, 300801, grout=1, tone=0.04, base=0.58, sheen=0.04)
    c.paint(~face, "grout_dirty")
    specks(c, 300802, 0.06, 0.08, face)
    c.shade += (fbm(5, 3, 300803) - 0.5) * 0.08 * face
    return c.render(dither=0.3, grain=0.2, seed=300804)


@tex("floor_tile_quarry", "Terracotta Quarry Tiles", "floor", "urban medieval ancient",
     "tile terracotta quarry red clay kitchen farmhouse unglazed warm", "fc_floors")
def floor_tile_quarry():
    """Unglazed terracotta squares that vary in colour, wide dark joints, worn smooth on the walkway."""
    r = rng(300900)
    c = Canvas("quarry")
    tid, ux, uy = grid_layout(16, 16)
    face = (ux < 14) & (uy < 14)
    t = r.normal(0, 0.08, int(tid.max()) + 1)
    ed = np.minimum(np.minimum(ux, uy), np.minimum(13 - ux, 13 - uy))
    c.shade = np.where(face, 0.55 + t[tid] + np.minimum(ed, 2) * 0.03 + (fbm(8, 3, 300901) - 0.5) * 0.12, 0.3)
    c.paint(~face, "grout_dirty")
    specks(c, 300902, 0.04, 0.15, face)
    c.shade[face & (fbm(2, 3, 300903) > 0.55)] += 0.06
    return c.render(dither=0.4, grain=0.25, seed=300904)


@tex("floor_tile_mosaic", "Small Bathroom Mosaic", "floor", "urban horror",
     "tile mosaic small white black bathroom shower penny grout pattern", "fc_floors")
def floor_tile_mosaic():
    """Small square bathroom mosaic: white chips in grey grout with little black rosettes, grime in the joints."""
    r = rng(301000)
    c = Canvas("tile_white")
    gx, gy, lx, ly = XX // 4, YY // 4, XX % 4, YY % 4
    face = (lx < 3) & (ly < 3)
    black = (np.isin(gx % 8, (3, 4)) & np.isin(gy % 8, (3, 4))) | ((gx % 8 == 0) & (gy % 8 == 0))
    tone = r.normal(0, 0.04, 256)[gy * 16 + gx]
    c.shade = np.where(face, 0.66 + tone, 0.5)
    c.shade[face & ((lx == 0) | (ly == 0))] += 0.06
    c.paint(face & black, "tile_black")
    c.shade[face & black] = (0.42 + tone)[face & black]
    c.paint(~face, "grout_dirty")
    c.shade[~face] = (0.55 + (fbm(16, 2, 301001) - 0.5) * 0.2)[~face]
    grime(c, 301002, 0.6, 0.3)
    return c.render(dither=0.25, grain=0.15, seed=301003)


@tex("floor_tile_encaustic", "Victorian Encaustic Tiles", "floor", "urban horror",
     "tile encaustic victorian patterned decorative antique geometric terracotta navy cream hallway", "fc_floors")
def floor_tile_encaustic():
    """Terracotta diamonds with navy centres on cream, black circles where four tiles meet, worn and crazed."""
    r = rng(301100)
    c = Canvas("glaze_cream")
    tid, ux, uy = grid_layout(16, 16)
    dia = np.abs(ux - 7.5) + np.abs(uy - 7.5)
    dc = np.hypot(np.minimum(ux + 0.5, 15.5 - ux), np.minimum(uy + 0.5, 15.5 - uy))
    c.shade = 0.62 + (fbm(8, 2, 301101) - 0.5) * 0.08
    for m, name, sh in ((dia < 6.0, "quarry", 0.58), (dia < 2.8, "glaze_navy", 0.55), (dc < 4.2, "tile_black", 0.42)):
        c.paint(m, name)
        c.shade[m] = sh
    grout = (ux == 15) | (uy == 15)
    c.paint(grout, "grout")
    c.shade[grout] = 0.4
    c.shade += np.clip(fbm(3, 4, 301102) - 0.55, 0, 1) * 0.35
    for _ in range(4):
        m = crack(r, r.uniform(0, 64), r.uniform(0, 64), int(r.integers(6, 14)), r.uniform(0, math.pi), 0.4, 0.05)
        draw_crack(c, m & ~grout, 0.2, 0.03)
    c.shade += (white(301103) - 0.5) * 0.04
    return c.render(dither=0.3, grain=0.15, seed=301104)


@tex("floor_tile_persian", "Persian Star Tiles", "floor", "ancient fantasy urban",
     "tile persian star cross pattern cobalt turquoise glazed islamic palace decorative", "fc_floors")
def floor_tile_persian():
    """Star-and-cross tiles: cobalt eight-pointed stars with white centres, turquoise crosses between, dark outlines."""
    r = rng(301200)
    c = Canvas("turquoise")
    tid, ux, uy = grid_layout(16, 16)
    dx, dy = np.abs(ux - 7.5), np.abs(uy - 7.5)
    star = (np.maximum(dx, dy) < 5.0) | (dx + dy < 7.4)
    c.shade = 0.55 + (fbm(8, 2, 301201) - 0.5) * 0.1
    c.paint(star, "glaze_lapis")
    c.shade[star] = (0.5 + (fbm(8, 2, 301202) - 0.5) * 0.08)[star]
    ctr = dx + dy < 2.6
    c.paint(ctr, "tile_white")
    c.shade[ctr] = 0.7
    edge = star & ~erode(star)
    c.paint(edge, "tile_dark")
    c.shade[edge] = 0.25
    fc_sheen(c, 0.06, 4)
    c.shade += np.clip(fbm(3, 3, 301203) - 0.6, 0, 1) * 0.3
    return c.render(dither=0.3, grain=0.15, seed=301204)


@tex("floor_tile_medieval", "Medieval Inlaid Tiles", "floor", "medieval fantasy horror",
     "tile medieval inlaid encaustic patterned red clay yellow slip abbey church castle worn", "fc_floors")
def floor_tile_medieval():
    """Red clay tiles inlaid with yellow slip rings, quatrefoils and corner arcs, worn through where people walked."""
    r = rng(301300)
    c = Canvas("quarry")
    tid, ux, uy = grid_layout(16, 16)
    face = (ux < 15) & (uy < 15)
    t = r.normal(0, 0.06, int(tid.max()) + 1)
    c.shade = np.where(face, 0.48 + t[tid] + (fbm(8, 3, 301301) - 0.5) * 0.1, 0.25)
    dx, dy = ux - 7, uy - 7
    d = np.hypot(dx, dy)
    alt = ((XX // 16 + YY // 16) % 2) == 0
    ring = np.abs(d - 5) < 0.8
    lobes = np.zeros((S, S), bool)
    for ax, ay in ((0, -3), (3, 0), (0, 3), (-3, 0)):
        lobes |= np.hypot(dx - ax, dy - ay) < 1.8
    arcs = np.abs(np.hypot(np.minimum(ux, 14 - ux), np.minimum(uy, 14 - uy)) - 5) < 0.8
    slip = face & np.where(alt, ring | lobes, arcs | (d < 1.5))
    slip &= fbm(4, 4, 301302) + (white(301303) - 0.5) * 0.2 > 0.38
    c.paint(slip, "slip_yellow")
    c.shade[slip] = (0.55 + (white(301304) - 0.5) * 0.15)[slip]
    c.paint(~face, "mortar_dark")
    return c.render(dither=0.35, grain=0.25, seed=301305)


@tex("floor_tile_cracked", "Cracked Broken Tiles", "floor", "urban horror postapoc",
     "tile white cracked broken missing damaged adhesive abandoned bathroom hospital", "fc_floors")
def floor_tile_cracked():
    """White tiles cracked across, three lifted out to the grey adhesive bed and its comb ridges, grime in the joints."""
    r = rng(301400)
    c = Canvas("tile_white")
    tid, ux, uy = grid_layout(16, 16)
    face = glaze_tiles(c, tid, ux, uy, 16, 16, 301401, grout=1, tone=0.03, base=0.66, sheen=0.05)
    c.paint(~face, "grout_dirty")
    gone = np.isin(tid, r.choice(np.unique(tid), 3, replace=False))
    c.paint(gone, "adhesive")
    c.shade[gone] = (0.45 + (((XX + YY) % 3) == 0) * 0.12 + (white(301402) - 0.5) * 0.1)[gone]
    c.shade += emboss(~gone, 0, 0, cast=0.25) * gone
    for _ in range(7):
        m = crack(r, r.uniform(0, 64), r.uniform(0, 64), int(r.integers(8, 20)), r.uniform(0, math.pi), 0.35, 0.08)
        draw_crack(c, m & face & ~gone, 0.35, 0.06)
    pebbles(c, r, 6, 0.8, 1.5, "tile_white")
    grime(c, 301403, 0.55, 0.3)
    return c.render(dither=0.3, grain=0.2, seed=301404)


@tex("floor_granite", "Granite Floor Slabs", "floor", "urban scifi military",
     "granite polished stone speckled pink grey black slab lobby bank luxury", "fc_floors")
def floor_granite():
    """Polished granite slabs: pink-grey with black and white crystals, hairline joints and a mirror sheen."""
    r = rng(301500)
    c = Canvas("granite")
    tid, ux, uy = grid_layout(32, 32)
    face = (ux > 0) & (uy > 0)
    t = r.normal(0, 0.03, int(tid.max()) + 1)
    c.shade = 0.55 + t[tid] + (fbm(8, 2, 301501) - 0.5) * 0.12
    dk = ((fbm(32, 1, 301502) > 0.74) | (white(301503) < 0.07)) & face
    lt = ((fbm(32, 1, 301504) > 0.78) | (white(301509) < 0.04)) & ~dk & face
    c.paint(dk, "granite_dk")
    c.shade[dk] = (0.5 + (white(301505) - 0.5) * 0.3)[dk]
    c.paint(lt, "granite_lt")
    c.shade[lt] = 0.6
    c.shade[~face] = 0.12
    fc_sheen(c, 0.12, 8, 1.0)
    return c.render(dither=0.2, grain=0.15, seed=301506)


@tex("floor_terrazzo", "Terrazzo", "floor", "urban scifi",
     "terrazzo chips speckled cream brass divider strips polished school airport lobby retro", "fc_floors")
def floor_terrazzo():
    """Cream terrazzo full of red, green and black chips, brass divider strips and a polished sheen."""
    r = rng(301600)
    c = Canvas("tz_matrix")
    c.shade = 0.62 + (fbm(4, 3, 301601) - 0.5) * 0.08
    cid, d1, d2 = voronoi(12, 12, 301602, jitter=0.9)
    n = int(cid.max()) + 1
    rad = r.uniform(0.9, 2.0, n)
    keep = r.random(n) < 0.6
    kind = r.integers(0, 4, n)
    chip = keep[cid] & (d1 < rad[cid])
    for k, name in enumerate(("tz_red", "tz_green", "tz_black", "granite_lt")):
        m = chip & (kind[cid] == k)
        c.paint(m, name)
        c.shade[m] = (0.55 + (white(301603 + k) - 0.5) * 0.3)[m]
    strip = (XX % 32 == 0) | (YY % 32 == 0)
    c.paint(strip, "brass")
    c.shade[strip] = 0.62
    specks(c, 301607, 0.03, 0.08, ~chip & ~strip)
    fc_sheen(c, 0.1, 6)
    return c.render(dither=0.25, grain=0.12, seed=301608)


@tex("floor_wood_dark", "Dark Walnut Floorboards", "floor", "urban horror medieval",
     "wood dark walnut mahogany planks floorboards polished hardwood mansion study", "fc_floors")
def floor_wood_dark():
    """Narrow dark walnut boards, deep polish catching a long reflection, fine grain and light scratches."""
    r = rng(301700)
    c = Canvas("walnut")
    sid, gap, butt, row, ly = fc_planks(c, r, 301701, h=8, k=30, turb=7.0, tone=0.06, base=0.5)
    fc_sheen(c, 0.12, 6)
    scratches(c, r, 10, 0.06, 3, 10, mask=~gap)
    c.paint(gap, "wood_gap")
    return c.render(dither=0.3, grain=0.15, seed=301702)


@tex("floor_wood_light", "Pine Floorboards", "floor", "urban medieval hunting",
     "wood light pine oak planks wide floorboards knots nails farmhouse cabin japanese pale", "fc_floors")
def floor_wood_light():
    """Wide pale pine boards with knots, square nail heads at the joists and a matt worn finish."""
    r = rng(301800)
    c = Canvas("pine")
    sid, gap, butt, row, ly = fc_planks(c, r, 301801, h=16, k=18, turb=9.0, tone=0.06, base=0.56)
    for _ in range(7):
        kx, ky = r.uniform(0, 64), int(r.integers(0, 4)) * 16 + r.uniform(4, 11)
        knot(c, kx, ky, ~gap, 1.2, 1.8, 0.3)
    nails = ((XX % 32 == 6) | (XX % 32 == 7)) & ((ly == 3) | (ly == 11)) & ~gap
    c.paint(nails, "iron_black")
    c.shade[nails] = 0.45
    c.paint(gap, "wood_gap")
    c.shade += np.clip(fbm(2, 3, 301802) - 0.5, 0, 1) * 0.12 * ~gap
    return c.render(dither=0.35, grain=0.2, seed=301803)


@tex("floor_wood_painted", "Painted Floorboards", "floor", "urban horror hunting",
     "wood painted floorboards grey blue chipped worn old house porch farmhouse", "fc_floors")
def floor_wood_painted():
    """Floorboards under grey-blue paint, worn and chipped back to bare wood along the walkway and the joints."""
    r = rng(301900)
    c = Canvas("oak")
    sid, gap, butt, row, ly = fc_planks(c, r, 301901, h=8, k=26, turb=8.0, tone=0.05, base=0.5)
    wood = c.shade.copy()
    paint = ~gap & ~(fbm(4, 4, 301902) + (white(301903) - 0.5) * 0.25 > 0.66)
    paint &= ~((ly == 0) & (white(301904) < 0.5))
    c.paint(paint, "floor_paint")
    c.shade[paint] = (0.58 + (wood - 0.55) * 0.25 + (fbm(8, 2, 301905) - 0.5) * 0.06)[paint]
    c.shade += emboss(paint, 0.06, 0.0, cast=0.12) * ~paint * ~gap
    c.paint(gap, "wood_gap")
    c.shade[gap] = 0.1
    return c.render(dither=0.35, grain=0.2, seed=301906)


@tex("floor_wood_rotten", "Rotten Floorboards", "floor", "horror urban postapoc hunting",
     "wood rotten broken water damaged floorboards hole mold abandoned house decay", "fc_floors")
def floor_wood_rotten():
    """Water-ruined boards: black rot stains, mould, a board broken through to the dark and split ends."""
    r = rng(302000)
    c = Canvas("oak")
    sid, gap, butt, row, ly = fc_planks(c, r, 302001, h=8, k=26, turb=8.0, tone=0.08, base=0.46)
    rot = blob_mask(302002, 0.3, 3, 4, jag=0.2) & ~gap
    c.paint(rot, "rot_wood")
    c.shade[rot] = (c.shade - 0.06)[rot]
    c.shade[tide_ring(rot)] -= 0.1
    hole = (row == 3) & (np.abs(wrapd(XX + 0.5, 30)) < 9 + (white(302003) - 0.5) * 3) & ~gap
    hole |= ragged(r, 30, 28, 7, 3, 12, 0.4)
    c.paint(hole, "void_dark")
    c.shade[hole] = 0.08
    c.shade += emboss(~hole, 0.0, 0.0, cast=0.3) * hole
    c.shade[dilate(hole) & ~hole] += 0.08
    mold = (fbm(16, 2, 302004) > 0.7) & rot
    c.paint(mold, "mold_black")
    c.shade[mold] = 0.35
    c.paint(gap & ~hole, "wood_gap")
    return c.render(dither=0.4, grain=0.3, seed=302005)


@tex("floor_barn", "Barn Floor", "floor", "hunting medieval horror",
     "wood barn stable rough boards straw hay farm countryside rural old farmhouse", "fc_floors")
def floor_barn():
    """Rough grey barn boards half buried under loose straw and hay, dust in the gaps."""
    r = rng(302100)
    c = Canvas("barn")
    sid, gap, butt, row, ly = fc_planks(c, r, 302101, h=16, k=14, turb=12.0, tone=0.07, base=0.5)
    c.paint(gap, "wood_gap")
    m = mat(c, "straw")
    heap = fbm(3, 3, 302103) > 0.45
    for _ in range(260):
        x, y = r.uniform(0, 64), r.uniform(0, 64)
        if not heap[int(y), int(x)]:
            continue
        a, L = 0.35 + r.normal(0, 0.5), int(r.integers(5, 12))
        ys, xs = line_pts(x, y, x + math.cos(a) * L, y + math.sin(a) * L)
        c.shade[(ys + 1) % S, xs] -= 0.1
        c.mat[ys, xs] = m
        c.shade[ys, xs] = r.uniform(0.3, 0.6)
    return c.render(dither=0.35, grain=0.25, seed=302102)


@tex("floor_ship_deck", "Ship Deck", "floor", "military hunting ancient",
     "wood deck ship teak planks caulked seams boat sailing pirate decking yacht", "fc_floors")
def floor_ship_deck():
    """Teak deck planks with black caulked seams, wooden plugs over the bolts and salt-bleached grain."""
    r = rng(302200)
    c = Canvas("teak")
    sid, gap, butt, row, ly = fc_planks(c, r, 302201, h=8, k=22, turb=7.0, tone=0.05, base=0.55)
    c.shade[butt] = 0.47
    c.paint(gap, "caulk")
    c.shade[gap] = 0.12
    plug = ((np.abs(wrapd(XX + 0.5, 12)) < 1.1) | (np.abs(wrapd(XX + 0.5, 44)) < 1.1)) & (ly >= 2) & (ly <= 4)
    c.shade[plug] += 0.1
    c.shade += np.clip(fbm(3, 3, 302202) - 0.45, 0, 1) * 0.25 * ~gap
    return c.render(dither=0.35, grain=0.2, seed=302203)


@tex("floor_laminate", "Laminate Flooring", "floor", "urban",
     "laminate vinyl plank wood effect cheap apartment engineered modern floating bevel", "fc_floors")
def floor_laminate():
    """Cheap wood-look laminate: long printed boards that repeat their pattern, bevelled edges and a plastic sheen."""
    r = rng(302300)
    c = Canvas("laminate")
    row, ly = YY // 8, YY % 8
    off = (row * 21) % S
    xs = (XX + off) % 32
    pr = fbm(8, 3, 302301, aspect=(0.25, 4))[:8, :32]
    c.shade = 0.55 + (pr[ly, xs] - 0.5) * 0.22 + (fbm(8, 2, 302302, aspect=(0.25, 4)) - 0.5) * 0.04
    c.shade += ((row % 3) - 1) * 0.04
    joint = (ly == 7) | (xs == 0)
    c.shade[joint] = 0.25
    c.shade[(ly == 0) & ~joint] += 0.06
    fc_sheen(c, 0.1, 5)
    return c.render(dither=0.25, grain=0.1, seed=302303)


@tex("floor_tatami", "Tatami Mats", "floor", "ancient fantasy",
     "tatami mat japanese woven rush straw dojo traditional edge binding", "fc_floors")
def floor_tatami():
    """Woven rush tatami mats laid half-offset, each edged with a dark cloth binding along its long sides."""
    r = rng(302400)
    c = Canvas("tatami")
    mx = XX % 32
    row = YY // 64
    weave = ((XX % 2) == 0) * 0.06 + (fbm(16, 2, 302401, aspect=(4, 0.25)) - 0.5) * 0.12
    c.shade = 0.55 + weave + (fbm(3, 3, 302402) - 0.5) * 0.1
    c.shade += np.where((XX // 32) % 2 == 0, 0.03, -0.03)
    edge = (mx < 3) | (mx > 28)
    c.paint(edge, "tatami_edge")
    c.shade[edge] = (0.45 + ((YY % 4) == 0) * 0.08)[edge]
    c.shade[(mx == 3) | (mx == 28)] -= 0.1
    seam = (((YY + (XX // 32) % 2 * 32) % 64) == 0) & ~edge
    c.shade[seam] = 0.2
    _ = row, r
    return c.render(dither=0.3, grain=0.2, seed=302403)


@tex("floor_bamboo", "Bamboo Flooring", "floor", "ancient fantasy nature urban",
     "bamboo strips flooring nodes pale golden asian modern eco", "fc_floors")
def floor_bamboo():
    """Pressed bamboo strips: long golden slats with the dark growth nodes staggered across them."""
    r = rng(302500)
    c = Canvas("bamboo_fl")
    lx = XX % 8
    sid = XX // 8
    t = r.normal(0, 0.05, 8)
    c.shade = 0.55 + t[sid] + (fbm(16, 2, 302501, aspect=(4, 0.25)) - 0.5) * 0.12
    c.shade[lx == 0] = 0.25
    c.shade[lx == 1] += 0.06
    node_y = r.integers(0, 64, 8)
    node = (np.abs(wrapd(YY + 0.5, node_y[sid] + 0.5)) < 1.0) & (lx > 0)
    c.shade[node] -= 0.18
    c.shade[shift(node, 1, 0) & ~node & (lx > 0)] += 0.08
    fc_sheen(c, 0.08, 6)
    return c.render(dither=0.3, grain=0.15, seed=302502)


# ===========================================================================
# Floor and ceiling library, part B: metal, carpet, industrial, medical,
# outdoor, fantasy and sci-fi floors.
# ===========================================================================

PAL.update({
    "tread_alu":   ramp("3c4246 565c62 72787e 8e9498 a8adb0 bcc0c2 cacdce", 9),
    "carpet_beige": ramp("4a4034 625646 7a6e5a 92846e a69880 b4a68e", 8),
    "carpet_blue": ramp("141e34 1e2c48 2a3c5e 384c72 485e86", 6),
    "carpet_teal": ramp("1a2a28 26403a 34564e 446a60 567c70", 6),
    "epoxy":       ramp("26302e 34403e 44524e 566660 6a7a72 7e8e84", 8),
    "vct_cream":   ramp("6e6856 8a8470 a49e88 b8b29c c6c0aa", 6),
    "vct_blue":    ramp("2e3a48 3e4c5c 506072 627488 74869a", 6),
    "or_green":    ramp("2e4238 3e564a 506a5c 64806e 789280 8aa290", 8),
    "hpl_grey":    ramp("3a3c3e 505356 686b6e 7e8184 92959a a2a5a8", 8),
    "alien_metal": ramp("12201c 1c3028 2a4434 3e5a3c 5a6e3e 7a7e44 98864e", 9),
    "wet_black":   ramp("08090c 0e1014 161a20 20252c 2c323a", 5),
    "slush":       ramp("3a3c3e 54585a 6e7274 888c8c a0a4a2", 6),
})


def fc_cells(points):
    """Nearest of a fixed list of points on the torus: (cell id, distance d1, distance to the second d2)."""
    x, y = XX + 0.5, YY + 0.5
    d = np.stack([np.hypot(wrapd(x, px), wrapd(y, py)) for px, py in points])
    order = np.argsort(d, 0)
    ds = np.take_along_axis(d, order[:2], 0)
    return order[0], ds[0], ds[1]


def fc_hex_points(cols=4, rows=4):
    return [((i + 0.5 * (j % 2)) * S / cols, (j + 0.5) * S / rows) for j in range(rows) for i in range(cols)]


@tex("floor_metal_rusted", "Rusted Steel Floor", "floor", "industrial horror postapoc military",
     "metal steel rusted corroded rust floor plates pitted abandoned ship factory", "fc_floors")
def floor_metal_rusted():
    """Steel floor plates eaten by rust: orange blooms, pitting, a hole rusted through and bolts at the corners."""
    r = rng(302600)
    c = Canvas("steel_plate")
    pid, lx, ly, face = panel_grid(c, 32, 32, 0.12, 0.08, 302601, 0.04)
    c.shade += (fbm(8, 3, 302602) - 0.5) * 0.12
    rust = ((fbm(4, 4, 302603) + (white(302604) - 0.5) * 0.15) > 0.48) & face
    c.paint(rust, "rust")
    c.shade[rust] = (0.45 + (fbm(16, 2, 302605) - 0.5) * 0.3)[rust]
    deep = rust & (fbm(16, 2, 302606) > 0.7)
    c.paint(deep, "rust_orange")
    c.shade[deep] = 0.55
    specks(c, 302607, 0.05, 0.2, rust)
    bolts = face & np.isin(lx, (3, 4)) & np.isin(ly, (3, 4)) | face & np.isin(lx, (27, 28)) & np.isin(ly, (27, 28))
    c.shade[bolts] += 0.2
    hole = ragged(r, 44, 20, 3.5, 2.5, 10, 0.4)
    c.paint(hole, "void_dark")
    c.shade[hole] = 0.06
    c.paint(dilate(hole) & ~hole, "rust_orange")
    return c.render(dither=0.4, grain=0.3, seed=302608)


@tex("floor_perforated", "Perforated Steel Panels", "floor", "industrial scifi military",
     "metal perforated panels holes steel galvanised floor walkway vent screen", "fc_floors")
def floor_perforated():
    """Galvanised floor panels punched with rows of round holes, dark below, screwed down at the corners."""
    c = Canvas("galv")
    pid, lx, ly, face = panel_grid(c, 32, 32, 0.1, 0.1, 302701, 0.03)
    c.shade += (fbm(6, 3, 302702) - 0.5) * 0.1
    holes = face & (np.hypot((lx % 4) - 1.5, (ly % 4) - 1.5) < 1.1) & (lx > 3) & (lx < 29) & (ly > 3) & (ly < 29)
    c.paint(holes, "void_dark")
    c.shade[holes] = 0.1
    c.shade[shift(holes, 1, 1) & ~holes & face] += 0.1
    screws = face & np.isin(lx, (2,)) & np.isin(ly, (2,)) | face & np.isin(lx, (30,)) & np.isin(ly, (30,))
    c.shade[screws] = 0.85
    return c.render(dither=0.3, grain=0.2, seed=302703)


@tex("floor_tread_alu", "Aluminium Tread Plate", "floor", "industrial military scifi urban",
     "metal aluminium tread plate bars anti slip bright truck ramp workshop", "fc_floors")
def floor_tread_alu():
    """Bright aluminium tread plate: groups of raised bars turned alternately, brushed and scuffed."""
    r = rng(302800)
    c = Canvas("tread_alu")
    c.shade = 0.52 + (fbm(4, 3, 302801) - 0.5) * 0.1 + (fbm(16, 2, 302802, aspect=(4, 0.25)) - 0.5) * 0.08
    cx, cy = XX % 8, YY % 8
    horiz = ((XX // 8 + YY // 8) % 2) == 0
    a, b = np.where(horiz, cx, cy), np.where(horiz, cy, cx)
    bar = (b % 2 == 1) & (b <= 5) & (a >= 1) & (a <= 6)
    c.shade[bar] += 0.22
    c.shade[shift(bar, 1, 1) & ~bar] -= 0.15
    fc_sheen(c, 0.08, 4)
    scratches(c, r, 10, 0.08)
    return c.render(dither=0.3, grain=0.2, seed=302803)


@tex("floor_carpet_plain", "Beige Carpet", "floor", "urban horror",
     "carpet beige plain residential bedroom living room house soft wall to wall", "fc_floors")
def floor_carpet_plain():
    """Plain beige wall-to-wall carpet: soft pile, faint vacuum stripes and a flattened path."""
    r = rng(302900)
    c = Canvas("carpet_beige")
    c.shade = 0.55 + (white(302901) - 0.5) * 0.16 + (fbm(16, 2, 302902) - 0.5) * 0.08 + (fbm(3, 3, 302903) - 0.5) * 0.08
    c.shade += ((XX // 8) % 2) * 0.025
    c.shade += np.clip(fbm(2, 3, 302904) - 0.55, 0, 1) * 0.2
    st = ragged(r, 46, 18, 3, 2, 12, 0.3)
    c.shade[st] -= 0.1
    return c.render(dither=0.3, grain=0.25, seed=302905)


@tex("floor_carpet_blue", "Blue Commercial Carpet", "floor", "urban",
     "carpet blue commercial loop pile flecked office hotel hospital corridor hard wearing", "fc_floors")
def floor_carpet_blue():
    """Hard-wearing blue loop-pile carpet with light flecks, worn grey down the middle of the corridor."""
    c = Canvas("carpet_blue")
    loops = (((XX + (YY // 2) % 2) % 2) == 0) * 0.08
    c.shade = 0.5 + loops + (white(303001) - 0.5) * 0.12 + (fbm(8, 2, 303002) - 0.5) * 0.06
    fleck = white(303003) < 0.05
    c.paint(fleck, "carpet_teal")
    c.shade[fleck] = 0.7
    c.shade += np.exp(-(wrapd(YY + 0.5, 32) / 12.0) ** 2) * 0.08
    grime(c, 303004, 0.62, 0.2)
    return c.render(dither=0.25, grain=0.2, seed=303005)


@tex("floor_carpet_bloody", "Bloodstained Carpet", "floor", "horror urban",
     "carpet bloodstained blood soaked stain drag trail murder crime scene horror beige", "fc_floors")
def floor_carpet_bloody():
    """Beige carpet soaked with a dark blood pool and a smeared drag trail, the pile matted around them."""
    r = rng(303100)
    c = Canvas("carpet_beige")
    c.shade = 0.52 + (white(303101) - 0.5) * 0.16 + (fbm(16, 2, 303102) - 0.5) * 0.08
    m = blood_splat(c, r, 20, 24, 6, 303103, drips=0, fresh=False, droplets=12)
    trail = np.zeros((S, S), bool)
    for t in np.linspace(0, 1, 40):
        x = 24 + t * 38
        y = 28 + math.sin(t * 3.0) * 6 + t * 18
        trail |= disc(x, y, 2.6 - t * 1.2) & (white(303104 + int(t * 7)) < 0.85 - t * 0.3)
    c.paint(trail, "blood_dry")
    c.shade[trail] = (0.42 + (white(303112) - 0.5) * 0.2)[trail]
    soak = dilate(dilate(m | trail)) & ~(m | trail)
    c.shade[soak] -= 0.1
    return c.render(dither=0.3, grain=0.25, seed=303113)


@tex("floor_carpet_burned", "Burned Carpet", "floor", "horror urban postapoc military",
     "carpet burned charred fire damaged melted scorched ash boards", "fc_floors")
def floor_carpet_burned():
    """Green carpet burned through: charred black patches with melted edges, ash, and floorboards showing in the middle."""
    r = rng(303200)
    c = Canvas("carpet_teal")
    c.shade = 0.5 + (white(303201) - 0.5) * 0.14 + (fbm(8, 2, 303202) - 0.5) * 0.08
    burn = blob_mask(303203, 0.2, 2, 4, jag=0.3)
    scorch(c, 32, 32, 40, 40, 303204, 0.25, None)
    c.paint(burn, "char")
    c.shade[burn] = (0.35 + (fbm(16, 2, 303205) - 0.5) * 0.25)[burn]
    edge = dilate(burn) & ~burn
    c.paint(edge, "soot")
    c.shade[edge] = 0.3
    core = erode(erode(erode(burn)))
    c.paint(core, "oak_dark")
    c.shade[core] = (0.28 + ((YY % 8) == 7) * -0.15 + (fbm(8, 2, 303206, aspect=(0.25, 4)) - 0.5) * 0.2)[core]
    ash = (white(303207) < 0.06) & burn
    c.paint(ash, "ash")
    c.shade[ash] = 0.65
    return c.render(dither=0.35, grain=0.3, seed=303208)


@tex("floor_carpet_moldy", "Moldy Wet Carpet", "floor", "horror urban postapoc",
     "carpet moldy mold wet water damaged rotten stained mildew abandoned flood", "fc_floors")
def floor_carpet_moldy():
    """Flood-ruined carpet: brown water rings, dark sodden patches and fuzzy black-green mould colonies."""
    r = rng(303300)
    c = Canvas("carpet_worn")
    c.shade = 0.52 + (white(303301) - 0.5) * 0.14 + (fbm(16, 2, 303302) - 0.5) * 0.06
    f = fbm(3, 4, 303303)
    c.shade -= np.clip(f - 0.45, 0, 1) * 0.5
    for lev in (0.45, 0.6):
        c.shade[np.abs(f - lev) < 0.01] -= 0.12
    wet = f > 0.45
    mold = wet & (fbm(16, 2, 303304) + (white(303305) - 0.5) * 0.2 > 0.66)
    c.paint(mold, "mold_black")
    c.shade[mold] = (0.35 + (white(303306) - 0.5) * 0.3)[mold]
    fuzz = dilate(mold) & ~mold & (white(303307) < 0.6)
    c.paint(fuzz, "mold_green")
    c.shade[fuzz] = 0.45
    _ = r
    return c.render(dither=0.3, grain=0.3, seed=303308)


@tex("floor_epoxy", "Epoxy Resin Floor", "floor", "industrial scifi urban",
     "epoxy resin coated seamless glossy flake chemical resistant lab workshop garage factory", "fc_floors")
def floor_epoxy():
    """Seamless glossy epoxy coat in blue-grey with scattered colour flakes and the reflection of a light."""
    c = Canvas("epoxy")
    c.shade = 0.55 + (fbm(3, 3, 303401) - 0.5) * 0.06
    fl = white(303402)
    for name, lo, hi in (("tz_black", 0.0, 0.03), ("granite_lt", 0.03, 0.06), ("vct_cream", 0.06, 0.075)):
        m = (fl >= lo) & (fl < hi)
        c.paint(m, name)
        c.shade[m] = 0.55
    fc_sheen(c, 0.16, 10)
    c.shade += np.exp(-(wrapd(XX + 0.5, 20) / 2.0) ** 2) * 0.06
    return c.render(dither=0.2, grain=0.1, seed=303403)


@tex("floor_drain_channel", "Drainage Channel", "floor", "industrial urban military",
     "drain drainage channel gutter grate slot concrete trench wet factory kitchen car wash", "fc_floors")
def floor_drain_channel():
    """Concrete falling to a steel slot drain that runs across the floor, the grating dark below, wet streaks running in."""
    r = rng(303500)
    c = Canvas("concrete")
    plain_noise(c, 303501, 0.52, 0.16, 0.07)
    dy = np.abs(wrapd(YY + 0.5, 32))
    c.shade -= np.clip(1 - dy / 30, 0, 1) * 0.08
    frame = dy < 6
    c.paint(frame, "steel")
    c.shade[frame] = 0.55
    slot = dy < 4.5
    bars = slot & ((XX % 3) == 0)
    c.paint(slot & ~bars, "void_dark")
    c.shade[slot & ~bars] = 0.1
    c.shade[bars] = (0.5 - (YY - 28) * 0.01)[bars]
    c.shade[(YY == 26) | (YY == 37)] += 0.15
    wet = (fbm(16, 2, 303502, aspect=(0.25, 4)) > 0.6) & (dy < 16) & ~frame
    c.paint(wet, "concrete_wet")
    specks(c, 303503, 0.04, 0.12, ~frame)
    _ = r
    return c.render(dither=0.35, grain=0.25, seed=303504)


@tex("floor_vct", "Vinyl Composition Tiles", "floor", "urban horror",
     "vinyl vct tiles commercial linoleum school office hospital waxed cream blue checker", "fc_floors")
def floor_vct():
    """Waxed vinyl floor tiles: speckled cream with a blue tile in a checked pattern, streaky marbling and a dull shine."""
    r = rng(303600)
    c = Canvas("vct_cream")
    tid, ux, uy = grid_layout(16, 16)
    blue = ((XX // 16) % 2 == 0) & ((YY // 16) % 2 == 0)
    dirn = np.where(((XX // 16) + (YY // 16)) % 2 == 0, fbm(16, 2, 303601, aspect=(4, 0.25)), fbm(16, 2, 303602, aspect=(0.25, 4)))
    c.shade = 0.58 + (dirn - 0.5) * 0.16 + r.normal(0, 0.03, int(tid.max()) + 1)[tid]
    c.paint(blue, "vct_blue")
    c.shade[(ux == 0) | (uy == 0)] -= 0.12
    specks(c, 303603, 0.05, 0.12)
    fc_sheen(c, 0.07, 4)
    scuffs(c, r, 14, 0, 64, 0.15)
    return c.render(dither=0.3, grain=0.2, seed=303604)


@tex("floor_operating", "Operating Theatre Floor", "floor", "urban horror scifi",
     "operating room theatre surgical floor green conductive seamless hospital examination sterile", "fc_floors")
def floor_operating():
    """Seamless pale green conductive flooring with fine speckle, copper strips set in a grid and a scrubbed sheen."""
    c = Canvas("or_green")
    c.shade = 0.6 + (fbm(4, 3, 303701) - 0.5) * 0.08 + (white(303702) - 0.5) * 0.08
    specks(c, 303703, 0.04, 0.12)
    strip = (XX % 32 == 0) | (YY % 32 == 0)
    c.paint(strip, "copper")
    c.shade[strip] = 0.55
    fc_sheen(c, 0.1, 6)
    return c.render(dither=0.25, grain=0.15, seed=303704)


@tex("floor_morgue", "Morgue Drain Floor", "floor", "horror urban",
     "morgue autopsy tiles drain floor stained grey white small tiles mortuary slaughterhouse", "fc_floors")
def floor_morgue():
    """Small grey-white tiles falling to a round drain grate, rust-brown stains running toward it."""
    r = rng(303800)
    c = Canvas("tile_white")
    tid, ux, uy = grid_layout(8, 8)
    face = glaze_tiles(c, tid, ux, uy, 8, 8, 303801, grout=1, tone=0.03, base=0.6, sheen=0.03)
    c.paint(~face, "grout_dirty")
    d = np.hypot(wrapd(XX + 0.5, 32), wrapd(YY + 0.5, 32))
    c.shade -= np.clip(1 - d / 32, 0, 1) * 0.1
    st = (fbm(3, 4, 303802) * np.clip(1.4 - d / 28, 0, 1)) > 0.45
    c.paint(st & face, "rust_stain")
    c.shade[st & face] -= 0.05
    drain = d < 6
    c.paint(drain, "steel")
    c.shade[drain] = 0.5
    slots = drain & (d < 5) & (((XX + YY) % 3) == 0)
    c.shade[slots] = 0.08
    c.shade[np.abs(d - 6) < 0.6] = 0.3
    _ = r
    return c.render(dither=0.3, grain=0.2, seed=303803)


@tex("floor_lab_contaminated", "Contaminated Lab Floor", "floor", "scifi horror industrial",
     "lab laboratory contaminated spill chemical toxic green stain corroded etched hazardous", "fc_floors")
def floor_lab_contaminated():
    """White lab tiles fouled by a green chemical spill: etched and stained round the edges, splashes and a scorch."""
    r = rng(303900)
    c = Canvas("lab_white")
    tid, ux, uy = grid_layout(32, 32)
    c.shade = np.where((ux > 0) & (uy > 0), 0.66 + (fbm(6, 2, 303901) - 0.5) * 0.06, 0.4)
    spill = blob_mask(303902, 0.13, 2, 4, jag=0.2)
    for _ in range(14):
        spill |= disc(r.uniform(0, 64), r.uniform(0, 64), r.uniform(0.6, 1.6)) & (white(303903) < 1)
    etch = dilate(dilate(spill)) & ~spill
    c.paint(etch, "contam")
    c.shade[etch] = 0.35
    c.paint(spill, "acid")
    c.shade[spill] = (0.45 + (fbm(8, 2, 303904) - 0.5) * 0.3)[spill]
    c.shade[spill & (white(303905) < 0.04)] += 0.3
    scorch(c, 12, 50, 9, 6, 303906, 0.35, None)
    return c.render(dither=0.3, grain=0.2, seed=303907)


@tex("floor_biohazard", "Biohazard Floor Marking", "floor", "scifi horror industrial military",
     "biohazard symbol marking painted floor quarantine containment warning yellow black lab", "fc_floors")
def floor_biohazard():
    """A yellow biohazard roundel painted on grey epoxy: the black three-part symbol in a black ring, worn by traffic."""
    c = Canvas("epoxy")
    c.shade = 0.5 + (fbm(3, 3, 304001) - 0.5) * 0.08
    d = np.hypot(wrapd(XX + 0.5, 32), wrapd(YY + 0.5, 32))
    disk = d < 24
    sym = np.zeros((S, S), bool)
    for k in range(3):
        a = -math.pi / 2 + k * 2 * math.pi / 3
        outer = np.hypot(wrapd(XX + 0.5, 32 + math.cos(a) * 8.5), wrapd(YY + 0.5, 32 + math.sin(a) * 8.5)) < 8.5
        inner = np.hypot(wrapd(XX + 0.5, 32 + math.cos(a) * 11), wrapd(YY + 0.5, 32 + math.sin(a) * 11)) < 5.5
        sym |= outer & ~inner
    sym |= (np.abs(d - 8.5) < 1.6)
    sym &= ~(d < 3.0)
    ring = (d >= 24) & (d < 26.5)
    yellow = stencil(c, disk & ~sym, "hz_yellow", 304002, 0.62, 0.9)
    black = stencil(c, (sym & disk) | ring, "hz_black", 304003, 0.35, 0.9)
    _ = yellow, black
    fc_sheen(c, 0.06, 6)
    return c.render(dither=0.3, grain=0.2, seed=304004)


@tex("floor_cleanroom", "Cleanroom Floor", "floor", "scifi industrial",
     "cleanroom raised floor perforated white panels sterile high tech lab air return", "fc_floors")
def floor_cleanroom():
    """White raised floor panels for a cleanroom: alternate panels finely perforated for the air return, grey frames."""
    c = Canvas("lab_white")
    lx, ly = XX % 16, YY % 16
    face = (lx > 0) & (ly > 0)
    c.shade = np.where(face, 0.68 + (fbm(8, 2, 304101) - 0.5) * 0.04, 0.35)
    c.shade[face & ((lx == 1) | (ly == 1))] += 0.04
    perf = face & (((XX // 16) + (YY // 16)) % 2 == 0) & (lx % 2 == 0) & (ly % 2 == 0) & (lx > 2) & (lx < 15) & (ly > 2) & (ly < 15)
    c.shade[perf] = 0.3
    fc_sheen(c, 0.05, 6)
    return c.render(dither=0.2, grain=0.1, seed=304102)


@tex("floor_raised_access", "Raised Access Floor", "floor", "scifi industrial urban military",
     "raised access floor server room data centre panels lifted cables computer grey vent tile", "fc_floors")
def floor_raised_access():
    """Grey laminate access panels on pedestals: one vent tile, one lifted to show the cables in the void below."""
    r = rng(304200)
    c = Canvas("hpl_grey")
    pid, lx, ly, face = panel_grid(c, 32, 32, 0.15, 0.06, 304201, 0.02)
    c.shade += (white(304202) - 0.5) * 0.08 * face
    vent = face & (pid == 0) & (lx > 3) & (lx < 29) & (ly > 3) & (ly < 29) & ((lx % 3) == 0)
    c.shade[vent] = 0.2
    lifted = (pid == 3) & face
    c.paint(lifted, "void_dark")
    c.shade[lifted] = 0.1
    for k, name in enumerate(("cable", "cable_red", "cable_yel", "cable")):
        y0 = 36 + k * 6
        cab = lifted & (np.abs(YY - y0 - np.sin((XX + k * 7) / 5.0) * 1.5) < 1.2)
        c.paint(cab, name)
        c.shade[cab] = 0.5
    c.shade += emboss(~lifted, 0, 0, cast=0.3) * lifted
    _ = r
    return c.render(dither=0.25, grain=0.15, seed=304203)


@tex("floor_asphalt_cracked", "Cracked Asphalt", "floor", "urban postapoc military",
     "asphalt cracked broken pothole road weeds abandoned street tarmac alligator", "fc_floors")
def floor_asphalt_cracked():
    """Old asphalt broken into alligator cracks, a pothole holding rainwater and weeds pushing up the gaps."""
    r = rng(304300)
    c = Canvas("asphalt")
    c.shade = 0.52 + (white(304301) - 0.5) * 0.3 + (fbm(4, 3, 304302) - 0.5) * 0.15
    c.shade[white(304303) < 0.05] += 0.18
    cr, cid = mud_cracks(c, 6, 304304, "tar", 0.9, 0.05)
    c.shade[cr] = 0.15
    hole = ragged(r, 40, 40, 8, 6, 16, 0.35)
    c.paint(hole, "puddle")
    c.shade[hole] = (0.35 + (fbm(6, 2, 304305) - 0.5) * 0.2)[hole]
    c.shade[hole & ((XX + YY * 2) % 12 < 2)] += 0.12
    c.shade[dilate(hole) & ~hole] -= 0.15
    weeds = dilate(cr) & (fbm(4, 3, 304306) > 0.62) & ~hole
    blades(c, r, 120, "grass", 2, 4, 0.6, 0.35, 0.4, mask=weeds, seed=304307)
    return c.render(dither=0.4, grain=0.3, seed=304308)


@tex("floor_asphalt_wet", "Wet Asphalt", "floor", "urban horror postapoc",
     "asphalt wet rain puddles reflection night street road pavement glistening", "fc_floors")
def floor_asphalt_wet():
    """Rain-soaked asphalt at night: near-black, glistening grit and puddles mirroring a pale sky."""
    c = Canvas("wet_black")
    c.shade = 0.45 + (white(304401) - 0.5) * 0.3 + (fbm(4, 3, 304402) - 0.5) * 0.12
    glint = white(304403) < 0.04
    c.shade[glint] += 0.4
    pud = keep_big(blob_mask(304404, 0.16, 3, 4, jag=0.1), 1)
    c.paint(pud, "sky_refl")
    c.shade[pud] = (0.3 + (fbm(4, 2, 304405) - 0.5) * 0.25 + np.clip(np.sin((XX + YY) / 5.0), 0, 1) * 0.08)[pud]
    c.shade[tide_ring(pud)] = 0.15
    return c.render(dither=0.35, grain=0.25, seed=304406)


@tex("floor_snow_packed", "Packed Snow and Slush", "floor", "nature military urban postapoc",
     "snow packed compacted tyre tracks ruts slush grey trampled winter road", "fc_floors")
def floor_snow_packed():
    """Trampled, compacted snow: two tyre ruts of grey slush and boot prints pressed into the crust."""
    r = rng(304500)
    c = Canvas("snow")
    c.shade = 0.62 + (fbm(4, 4, 304501) - 0.5) * 0.15 + (white(304502) - 0.5) * 0.06
    rut = (np.abs(wrapd(XX + 0.5, 16)) < 5) | (np.abs(wrapd(XX + 0.5, 46)) < 5)
    slush = rut & (fbm(16, 2, 304503, aspect=(4, 0.25)) > 0.35)
    c.paint(slush, "slush")
    c.shade[slush] = (0.45 + (fbm(16, 2, 304504, aspect=(4, 0.25)) - 0.5) * 0.3)[slush]
    tread = rut & ((YY % 4) == 0)
    c.shade[tread] -= 0.08
    for k in range(6):
        x, y = 30 + (k % 2) * 4, k * 11 + 3
        bp = ragged(r, x, y, 1.6, 3.2, 10, 0.2)
        c.shade[bp] -= 0.15
    return c.render(dither=0.3, grain=0.2, seed=304505)


@tex("floor_pine_needles", "Pine Needle Floor", "floor", "nature hunting medieval",
     "pine needles forest floor conifer cones brown soil woodland", "fc_floors")
def floor_pine_needles():
    """A deep litter of rust-brown pine needles over dark soil, a few cones and twigs."""
    r = rng(304600)
    c = Canvas("dirt")
    c.shade = 0.18 + (fbm(4, 3, 304601) - 0.5) * 0.12
    m = mat(c, "needles")
    for _ in range(420):
        x, y = r.uniform(0, 64), r.uniform(0, 64)
        a, L = r.uniform(0, math.pi), int(r.integers(4, 8))
        ys, xs = line_pts(x, y, x + math.cos(a) * L, y + math.sin(a) * L)
        c.shade[(ys + 1) % S, (xs + 1) % S] -= 0.06
        c.mat[ys, xs] = m
        c.shade[ys, xs] = r.uniform(0.4, 0.85)
    for _ in range(4):
        cx, cy = r.uniform(0, 64), r.uniform(0, 64)
        cone = np.hypot(wrapd(XX + 0.5, cx), wrapd(YY + 0.5, cy) * 0.6) < 3
        c.paint(cone, "bark")
        c.shade[cone] = (0.45 + ((XX + YY) % 2) * 0.15)[cone]
        c.shade[shift(cone, 1, 1) & ~cone] -= 0.15
    return c.render(dither=0.35, grain=0.3, seed=304602)


@tex("floor_overgrown", "Overgrown Flagstones", "floor", "nature medieval ancient fantasy postapoc",
     "overgrown ruins flagstones grass moss weeds abandoned reclaimed nature cobble", "fc_floors")
def floor_overgrown():
    """Old flagstones being swallowed: moss over the edges, grass and weeds thick in every joint."""
    r = rng(304700)
    c = Canvas("stone")
    bid, ux, uy, bw, bh, n = course_layout(r, (16, 16, 16, 16), (16, 24, 32))
    face, ed = block_faces(ux, uy, bw, bh, mortar=2)
    dress_stone(c, r, 304701, bid, n, face, ed, base=0.55, tone=0.08, chip=0.7)
    joint = ~face
    c.paint(joint, "dirt")
    moss = (fbm(4, 4, 304702) + np.clip(2 - ed, 0, 2) * 0.12 > 0.58)
    c.paint(moss & face, "moss")
    c.shade[moss & face] = (0.45 + (fbm(16, 2, 304703) - 0.5) * 0.3)[moss & face]
    blades(c, r, 500, "grass", 2, 5, 0.5, 0.35, 0.45, mask=dilate(joint), seed=304704)
    return c.render(dither=0.35, grain=0.25, seed=304705)


@tex("floor_runes", "Rune-Carved Stone", "floor", "fantasy medieval horror",
     "runes carved engraved glowing magic stone floor enchanted arcane sigils fantasy", "fc_floors")
def floor_runes():
    """Dark stone flags cut with rows of angular runes that glow a cold blue from inside the grooves."""
    r = rng(304800)
    c = Canvas("rune_stone")
    tid, ux, uy = grid_layout(32, 32)
    face, ed = block_faces(ux, uy, 32, 32, mortar=1)
    dress_stone(c, r, 304801, tid, int(tid.max()) + 1, face, ed, base=0.45, tone=0.05, chip=0.4)
    pen = Pen()
    for ty in (0, 32):
        for tx in (0, 32):
            for k in range(3):
                x0, y0 = tx + 5 + k * 8, ty + 10
                for seg in range(3):
                    a = r.choice([0, math.pi / 2, math.pi / 4, -math.pi / 4])
                    L = r.uniform(3, 6)
                    xs, ys = x0 + r.uniform(0, 4), y0 + r.uniform(0, 10)
                    pen.line([(xs, ys), (xs + math.cos(a) * L, ys + math.sin(a) * L)])
    rune = pen.mask() & face
    c.paint(rune, "rune_glow")
    c.shade[rune] = 0.75
    halo = dilate(rune) & ~rune & face
    c.shade[halo] += 0.08
    return c.render(dither=0.3, grain=0.2, seed=304802)


@tex("floor_crystal", "Crystal Floor", "floor", "fantasy scifi",
     "crystal enchanted faceted violet glowing gem cave magic floor shards", "fc_floors")
def floor_crystal():
    """A floor of fused violet crystal: sharp facets, bright edges and cyan light deep inside."""
    r = rng(304900)
    c = Canvas("crystal_violet")
    cid, d1, d2 = voronoi(5, 5, 304901, jitter=0.9)
    n = int(cid.max()) + 1
    gx, gy = r.normal(0, 1, n), r.normal(0, 1, n)
    c.shade = 0.5 + (gx[cid] * (XX % 64) / 64 + gy[cid] * (YY % 64) / 64) * 0.0 + gx[cid] * 0.08 + gy[cid] * 0.05
    c.shade += (d1 / 14.0) * 0.15
    edge = (d2 - d1) < 1.0
    c.shade[edge] = 0.85
    glow = (fbm(4, 3, 304902) > 0.6) & ~edge
    c.paint(glow, "crystal_cyan")
    c.shade[glow] = (0.5 + (d1 / 14.0) * 0.3)[glow]
    c.shade[white(304903) < 0.01] = 0.95
    return c.render(dither=0.3, grain=0.15, seed=304904)


@tex("floor_bones", "Bone-Strewn Floor", "floor", "horror fantasy prehistoric",
     "bones skulls ribs strewn floor ossuary lair dungeon cave remains charnel", "fc_floors")
def floor_bones():
    """Packed earth littered with old bones: long bones, ribs, a skull or two, all yellowed and gnawed."""
    r = rng(305000)
    c = Canvas("dirt")
    c.shade = 0.35 + (fbm(4, 3, 305001) - 0.5) * 0.15 + (white(305002) - 0.5) * 0.08
    pen = Pen()
    for _ in range(14):
        x, y = r.uniform(0, 64), r.uniform(0, 64)
        a, L = r.uniform(0, math.pi), r.uniform(6, 13)
        x1, y1 = x + math.cos(a) * L, y + math.sin(a) * L
        pen.line([(x, y), (x1, y1)], width=2)
        for ex, ey in ((x, y), (x1, y1)):
            pen.ellipse(ex - 1.6, ey - 1.6, ex + 1.6, ey + 1.6)
    for _ in range(3):
        x, y = r.uniform(0, 64), r.uniform(0, 64)
        pen.ellipse(x - 4, y - 3.5, x + 4, y + 4)
    bone = pen.mask()
    c.paint(bone, "bone")
    c.shade[bone] = (0.6 + (fbm(8, 2, 305003) - 0.5) * 0.25)[bone]
    c.shade += emboss(bone, 0.12, 0.08, 0.25, 1) * ~bone
    c.shade[bone & ~shift(bone, -1, 0)] += 0.1
    sk = np.zeros((S, S), bool)
    for _ in range(3):
        x, y = r.uniform(0, 64), r.uniform(0, 64)
        sk |= disc(x - 1.6, y, 1.0) | disc(x + 1.6, y, 1.0)
    c.shade[sk & bone] = 0.15
    return c.render(dither=0.35, grain=0.25, seed=305004)


@tex("floor_dragon_lair", "Dragon Lair Floor", "floor", "fantasy medieval",
     "dragon lair scorched stone claw marks gouges gold coins treasure burned basalt cave", "fc_floors")
def floor_dragon_lair():
    """Fire-blackened rock torn by deep claw gouges, scattered with gold coins and the odd gem."""
    r = rng(305100)
    c = Canvas("basalt")
    c.shade = 0.38 + (fbm(4, 4, 305101) - 0.5) * 0.2 + (white(305102) - 0.5) * 0.06
    scorch(c, 20, 40, 26, 22, 305103, 0.25, None)
    for k in range(4):
        x0 = 6 + k * 5
        gouge = np.abs(YY - (8 + (XX - x0) * 0.55)) < 1.0
        gouge &= (XX >= x0) & (XX < x0 + 26)
        c.shade[gouge] = 0.08
        c.shade[shift(gouge, 1, 0) & ~gouge] += 0.15
    for _ in range(22):
        x, y = r.uniform(0, 64), r.uniform(28, 64)
        coin = np.hypot(wrapd(XX + 0.5, x), wrapd(YY + 0.5, y) * 1.4) < 1.6
        c.paint(coin, "glaze_gold")
        c.shade[coin] = r.uniform(0.5, 0.85)
        c.shade[shift(coin, 1, 1) & ~coin] -= 0.15
    gem = disc(48, 50, 1.4)
    c.paint(gem, "sg_red")
    c.shade[gem] = 0.8
    return c.render(dither=0.35, grain=0.25, seed=305104)


@tex("floor_dwarven", "Dwarven Stone Floor", "floor", "fantasy medieval",
     "dwarven dwarf stone geometric carved granite gold inlay hall forge underground", "fc_floors")
def floor_dwarven():
    """Dark granite squares cut with deep angular key patterns, the grooves inlaid with dull gold."""
    r = rng(305200)
    c = Canvas("granite_dk")
    tid, ux, uy = grid_layout(32, 32)
    face, ed = block_faces(ux, uy, 32, 32, mortar=2)
    dress_stone(c, r, 305201, tid, int(tid.max()) + 1, face, ed, base=0.5, tone=0.04, chip=0.2, rough=0.15)
    ring = face & (np.maximum(np.abs(ux - 14.5), np.abs(uy - 14.5)) // 1 == 10)
    inner = face & (np.maximum(np.abs(ux - 14.5), np.abs(uy - 14.5)) // 1 == 5)
    spokes = face & ((ux == uy) | (ux == 29 - uy)) & (np.maximum(np.abs(ux - 14.5), np.abs(uy - 14.5)) < 10) & (np.maximum(np.abs(ux - 14.5), np.abs(uy - 14.5)) > 5)
    inlay = ring | inner | spokes
    c.paint(inlay, "brass")
    c.shade[inlay] = (0.5 + (white(305202) - 0.5) * 0.2)[inlay]
    c.shade[shift(inlay, 1, 1) & ~inlay & face] -= 0.1
    return c.render(dither=0.3, grain=0.2, seed=305203)


@tex("floor_cathedral", "Cathedral Marble Lozenges", "floor", "medieval fantasy horror urban",
     "cathedral church marble black white diamond lozenge checker gothic nave floor", "fc_floors")
def floor_cathedral():
    """Black and white marble lozenges laid on the diagonal, veined and worn, the way a great church nave is paved."""
    c = Canvas("marble_w")
    u, v = (XX + YY) % 32, (XX - YY) % 32
    black = (((XX + YY) // 32) + ((XX - YY) // 32)) % 2 == 0
    vein, halo = marble(305301, 2, 1, 4.0, 0.5)
    c.shade = 0.62 + halo * -0.08 + (fbm(6, 2, 305302) - 0.5) * 0.06
    c.shade[vein] -= 0.15
    c.paint(black, "marble_dk")
    joint = (u == 0) | (v == 0)
    c.shade[joint] = 0.3
    c.shade += np.clip(fbm(2, 3, 305303) - 0.55, 0, 1) * 0.15
    return c.render(dither=0.3, grain=0.15, seed=305304)


@tex("floor_tomb", "Tomb Slabs", "floor", "horror medieval fantasy ancient",
     "tomb grave slabs crypt inscription carved cross memorial church floor burial", "fc_floors")
def floor_tomb():
    """Worn grave slabs set in the floor, each cut with a cross and lines of eroded lettering."""
    r = rng(305400)
    c = Canvas("limestone")
    sx, sy = XX % 32, YY % 64
    face = (sx > 1) & (sx < 31) & (sy > 1) & (sy < 63)
    c.shade = np.where(face, 0.55 + (fbm(6, 3, 305401) - 0.5) * 0.12, 0.25)
    c.shade[face & ((sx == 2) | (sy == 2))] += 0.06
    cross = face & (((np.abs(sx - 16) < 1.5) & (sy > 6) & (sy < 26)) | ((np.abs(sy - 12) < 1.5) & (sx > 10) & (sx < 22)))
    c.shade[cross] -= 0.2
    letters = face & (sy > 32) & (sy < 54) & ((sy - 32) % 6 < 2) & (sx > 6) & (sx < 26) & (white(305402) < 0.55)
    c.shade[letters] -= 0.16
    c.shade -= np.clip(fbm(3, 4, 305403) - 0.55, 0, 1) * 0.3
    specks(c, 305404, 0.04, 0.12, face)
    lich = (fbm(16, 2, 305405) > 0.75) & face
    c.paint(lich, "lichen")
    _ = r
    return c.render(dither=0.35, grain=0.25, seed=305406)


@tex("floor_glass", "Glass Floor Panels", "floor", "scifi urban",
     "glass transparent floor panels steel frame reinforced void below reflection sci-fi", "fc_floors")
def floor_glass():
    """Thick glass panels in a steel frame over a deep dark drop, reflections on the glass and faint lights far below."""
    r = rng(305500)
    c = Canvas("void_dark")
    c.shade = 0.12 + (fbm(3, 3, 305501) - 0.5) * 0.06
    far = white(305502) < 0.006
    c.paint(far, "glow_amber")
    c.shade[far] = 0.6
    lx, ly = XX % 32, YY % 32
    frame = (lx < 2) | (ly < 2)
    pane = ~frame
    c.paint(pane & ~far, "glass")
    c.shade[pane & ~far] = (0.12 + np.clip(np.sin(2 * np.pi * (XX + YY * 0.5 + 8) / 32), 0, 1) ** 6 * 0.35)[pane & ~far]
    c.paint(frame, "steel")
    c.shade[frame] = np.where((lx == 0) | (ly == 0), 0.65, 0.45)[frame]
    bolt = np.isin(lx, (3,)) & np.isin(ly, (3,))
    c.shade[bolt] = 0.6
    _ = r
    return c.render(dither=0.25, grain=0.1, seed=305503)


@tex("floor_scifi_hex", "Hexagonal Sci-Fi Floor", "floor", "scifi",
     "sci-fi hexagonal hex tiles floor glowing seams futuristic panels cyan dark", "fc_floors")
def floor_scifi_hex():
    """Dark hexagonal floor plates with chamfered edges and cyan light glowing up through the seams."""
    c = Canvas("scifi_dark")
    cid, d1, d2 = fc_cells(fc_hex_points(4, 4))
    e = d2 - d1
    seam = e < 1.2
    c.shade = 0.45 + np.clip(e / 6, 0, 1) * 0.1 + (fbm(8, 2, 305601) - 0.5) * 0.06
    c.shade[(e >= 1.2) & (e < 2.2)] += 0.12
    c.paint(seam, "glow_cyan")
    c.shade[seam] = 0.75
    dot = d1 < 1.4
    c.shade[dot] = 0.25
    return c.render(dither=0.25, grain=0.12, seed=305602)


@tex("floor_scifi_white", "White Sci-Fi Floor", "floor", "scifi",
     "sci-fi white futuristic floor panels clean glossy station lab blue lights modular", "fc_floors")
def floor_scifi_white():
    """Clean white composite floor panels with grey seams, an inset strip and little blue status lights."""
    c = Canvas("white_panel")
    pid, lx, ly, face = panel_grid(c, 32, 16, 0.25, 0.06, 305701, 0.02)
    c.shade += 0.1
    strip = (np.abs(ly - 8) < 1) & (lx > 4) & (lx < 28)
    c.shade[strip] -= 0.15
    led = strip & np.isin(lx, (6, 26))
    c.paint(led, "glow_blue")
    c.shade[led] = 0.8
    fc_sheen(c, 0.08, 6)
    return c.render(dither=0.2, grain=0.1, seed=305702)


@tex("floor_alien_metal", "Alien Metal Floor", "floor", "scifi horror",
     "alien metal iridescent organic curved plates glyphs bronze green otherworldly ship", "fc_floors")
def floor_alien_metal():
    """Iridescent green-bronze plates that curve into one another like scales, cut with glowing glyph grooves."""
    r = rng(305800)
    c = Canvas("alien_metal")
    cid, d1, d2 = voronoi(4, 4, 305801, jitter=0.7, warp=6.0)
    e = d2 - d1
    c.shade = 0.35 + np.clip(e / 10, 0, 1) * 0.35 + (fbm(4, 3, 305802) - 0.5) * 0.15
    c.shade[e < 1.2] = 0.08
    pen = Pen()
    for _ in range(6):
        x, y = r.uniform(0, 64), r.uniform(0, 64)
        pen.ellipse(x - 2.5, y - 2.5, x + 2.5, y + 2.5)
        pen.line([(x, y), (x + r.uniform(-6, 6), y + r.uniform(-6, 6))])
    g = pen.mask() & ~erode(pen.mask()) & (e > 2)
    c.paint(g, "alien_glow")
    c.shade[g] = 0.7
    return c.render(dither=0.3, grain=0.15, seed=305803)


@tex("floor_neon", "Neon-Lit Wet Tiles", "floor", "scifi urban horror",
     "cyberpunk neon wet black tiles reflection pink cyan city night street club", "fc_floors")
def floor_neon():
    """Wet black tiles mirroring pink and cyan neon signs overhead, the light smeared into long streaks."""
    c = Canvas("wet_black")
    tid, ux, uy = grid_layout(16, 16)
    face = (ux > 0) & (uy > 0)
    c.shade = np.where(face, 0.4 + (fbm(8, 2, 305901) - 0.5) * 0.15, 0.12)
    pink = face & (np.abs(wrapd(XX + 0.5, 18)) < 3) & (fbm(16, 2, 305902, aspect=(4, 0.25)) > 0.35)
    cyan = face & (np.abs(wrapd(XX + 0.5, 46)) < 2.5) & (fbm(16, 2, 305903, aspect=(4, 0.25)) > 0.4)
    c.paint(pink, "neon_pink")
    c.shade[pink] = (0.45 + (fbm(16, 2, 305904, aspect=(4, 0.25)) - 0.5) * 0.4)[pink]
    c.paint(cyan, "glow_cyan")
    c.shade[cyan] = (0.4 + (fbm(16, 2, 305905, aspect=(4, 0.25)) - 0.5) * 0.4)[cyan]
    c.shade[(white(305906) < 0.03) & face] += 0.3
    return c.render(dither=0.3, grain=0.2, seed=305907)


@tex("floor_cryo", "Frozen Grating", "floor", "scifi horror military",
     "cryo cryogenic frozen ice frost grating steel cold freezer floor", "fc_floors")
def floor_cryo():
    """Steel bar grating crusted with frost and ice, blue cold rising from the dark below."""
    c = Canvas("steel")
    bars = ((XX % 6) < 2) | ((YY % 16) < 2)
    c.shade = np.where(bars, 0.55 + (fbm(8, 2, 306001) - 0.5) * 0.1, 0.15)
    c.shade[bars & (((XX % 6) == 0) | ((YY % 16) == 0))] += 0.12
    gap = ~bars
    c.paint(gap, "cryo_ice")
    c.shade[gap] = (0.08 + fbm(4, 3, 306002) * 0.15)[gap]
    frost = (fbm(4, 4, 306003) + (white(306004) - 0.5) * 0.3) > 0.58
    c.paint(frost & bars, "frost")
    c.shade[frost & bars] = (0.7 + (white(306005) - 0.5) * 0.2)[frost & bars]
    ice = blob_mask(306006, 0.08, 3, 4)
    c.paint(ice, "ice")
    c.shade[ice] = (0.55 + (fbm(8, 2, 306007) - 0.5) * 0.2)[ice]
    return c.render(dither=0.3, grain=0.2, seed=306008)


# ===========================================================================
# Floor and ceiling library, part C: ceilings, plus the wall and stair steps
# the style sets (cyberpunk, alien, prehistoric, post-apocalyptic, luxury) lacked.
# ===========================================================================

PAL.update({
    "tin":         ramp("3a3c3a 54575a 70747a 8c9096 a6aab0 bcc0c4", 8),
    "acoustic_bk": ramp("0e0e10 16161a 1e1e22 28282e 34343a", 5),
    "red_oxide":   ramp("2a0e0a 421610 5a2016 72301e 8a4028", 6),
    "pink_insul":  ramp("5a3a3a 7a5050 9a6a66 b8847c cc9a90", 6),
    "beadboard":   ramp("5e6466 7c8486 9aa2a2 b4bcba c6ccc8", 6),
    "hepa":        ramp("5a5e60 74787a 8e9294 a6aaac b8bcbc", 6),
    "station":     ramp("4a4e54 666c72 848a90 a0a6aa b8bcbe c8ccce", 8),
    "chitin":      ramp("1a1410 2a2018 3e3022 54422e 6a563c", 6),
})


def fc_beams(c, period, width, name, base=0.5, axis=0):
    """Beams every `period` px, `width` wide, lit along one edge; axis 0 runs them across (horizontal)."""
    coord = YY if axis == 0 else XX
    lb = coord % period
    beam = lb < width
    c.paint(beam, name)
    c.shade[beam] = (base + np.where(lb < 1, 0.15, 0) - np.where(lb == width - 1, 0.15, 0) + (fbm(8, 2, 9001 + period, aspect=(4, 0.25) if axis else (0.25, 4)) - 0.5) * 0.1)[beam]
    c.shade += emboss(beam, 0, 0, cast=0.25, cast_len=2) * ~beam
    return beam, lb


@tex("ceil_plaster", "Smooth Plaster Ceiling", "ceiling", "urban horror",
     "plaster smooth white painted drywall ceiling clean apartment house flat", "fc_ceilings")
def ceil_plaster():
    """A plain white painted ceiling: faint trowel sweeps, the odd hairline crack and a little shadow."""
    r = rng(310100)
    c = Canvas("ceil_white")
    c.shade = 0.62 + (fbm(2, 4, 310101) - 0.5) * 0.08 + (fbm(8, 2, 310102, aspect=(1, 0.3)) - 0.5) * 0.04
    m = crack(r, 10, 50, 22, -0.4, 0.4, 0.0)
    c.shade[m] -= 0.1
    return c.render(dither=0.25, grain=0.12, seed=310103)


@tex("ceil_mold", "Moldy Ceiling", "ceiling", "horror urban postapoc",
     "ceiling mold mould damp water stain peeling paint black mildew abandoned house rot", "fc_ceilings")
def ceil_mold():
    """Damp plaster ceiling: a brown water ring, black mould spreading out of it, paint peeling in flakes."""
    c = Canvas("ceil_white")
    c.shade = 0.6 + (fbm(3, 4, 310201) - 0.5) * 0.1
    f = fbm(2, 4, 310202)
    stain = f > 0.6
    c.paint(stain, "ceil_stain")
    c.shade[stain] = (0.55 - (f - 0.6) * 0.5)[stain]
    c.shade[np.abs(f - 0.6) < 0.01] -= 0.15
    mold = (f > 0.5) & (white(310204) < (f - 0.5) * 5) & (fbm(16, 2, 310203) > 0.35)
    c.paint(mold, "mold_black")
    c.shade[mold] = (0.35 + (white(310205) - 0.5) * 0.3)[mold]
    peel(c, 310206, 0.84, "plaster_dmg", 0.4, mask=~stain)
    return c.render(dither=0.3, grain=0.25, seed=310207)


@tex("ceil_soot", "Fire-Damaged Ceiling", "ceiling", "horror urban postapoc military",
     "ceiling burned fire damage soot smoke charred joists scorched plaster", "fc_ceilings")
def ceil_soot():
    """A ceiling after a fire: plaster blackened with soot, burnt through to charred joists in places."""
    r = rng(310300)
    c = Canvas("plaster_grim")
    c.shade = 0.5 + (fbm(3, 4, 310301) - 0.5) * 0.12
    c.shade -= np.clip(fbm(2, 4, 310302) - 0.35, 0, 1) * 0.8
    hole = blob_mask(310303, 0.3, 2, 3, jag=0.2)
    j = (XX % 16) < 7
    c.paint(hole, "void_dark")
    c.shade[hole] = 0.08
    joist = hole & j
    c.paint(joist, "char")
    c.shade[joist] = (0.45 + ((XX % 16) == 0) * 0.2 - ((XX % 16) == 6) * 0.2 + (white(310304) - 0.5) * 0.3)[joist]
    c.shade[(dilate(hole) & ~hole)] -= 0.1
    _ = r
    return c.render(dither=0.35, grain=0.3, seed=310305)


@tex("ceil_blood", "Blood-Spattered Ceiling", "ceiling", "horror",
     "ceiling blood splatter spray arterial tiles gore massacre horror drips", "fc_ceilings")
def ceil_blood():
    """Ceiling tiles spattered overhead: an arc of flung blood drops, a smear and runs gathering at the grid."""
    r = rng(310400)
    c = Canvas("ceil_tile")
    lx, ly = XX % 32, YY % 32
    face = (lx > 0) & (ly > 0)
    c.shade = np.where(face, 0.6 + (white(310401) - 0.5) * 0.08, 0.35)
    c.paint(~face, "tbar")
    m = np.zeros((S, S), bool)
    for t in np.linspace(0, 1, 44):
        a = 0.3 + t * 2.2
        x, y = 30 + math.cos(a) * 22, 34 + math.sin(a) * 14
        m |= disc(x + r.normal(0, 1.8), y + r.normal(0, 1.8), r.uniform(0.8, 2.4) * (1.2 - t * 0.6))
    m |= ragged(r, 44, 20, 5, 3, 14, 0.4)
    c.paint(m, "blood")
    c.shade[m] = (0.45 + (white(310402) - 0.5) * 0.2)[m]
    c.shade[tide_ring(m)] -= 0.1
    return c.render(dither=0.3, grain=0.2, seed=310403)


@tex("ceil_tiles_black", "Black Acoustic Tiles", "ceiling", "urban scifi horror",
     "ceiling black acoustic tiles fissured drop ceiling theatre studio club dark grid", "fc_ceilings")
def ceil_tiles_black():
    """Black fissured acoustic tiles in a dark grid, the kind over a theatre, studio or club."""
    c = Canvas("acoustic_bk")
    lx, ly = XX % 32, YY % 32
    face = (lx > 0) & (ly > 0)
    c.shade = np.where(face, 0.55 + (white(310501) - 0.5) * 0.15, 0.85)
    fis = face & (fbm(16, 2, 310502, aspect=(2, 0.5)) > 0.68)
    c.shade[fis] -= 0.2
    c.paint(~face, "tbar")
    c.shade[~face] = 0.25
    return c.render(dither=0.25, grain=0.2, seed=310503)


@tex("ceil_tin", "Pressed Tin Ceiling", "ceiling", "urban horror hunting",
     "ceiling pressed tin metal embossed panels decorative saloon diner restaurant victorian", "fc_ceilings")
def ceil_tin():
    """Pressed tin panels: a raised square with a domed boss in each, beaded borders and patches of tarnish."""
    c = Canvas("tin")
    lx, ly = XX % 16, YY % 16
    h = np.zeros((S, S))
    sq = (np.maximum(np.abs(lx - 7.5), np.abs(ly - 7.5)) < 5.5)
    h += sq * 1.0
    d = np.hypot(lx - 7.5, ly - 7.5)
    h += np.clip(1 - d / 3.0, 0, 1) * 1.5
    bead = ((lx == 0) | (ly == 0)) & (((XX + YY) % 2) == 0)
    h += bead * 0.8
    c.shade = 0.55 + relief(h, 0.35) + h * 0.03
    c.shade -= np.clip(fbm(3, 4, 310601) - 0.55, 0, 1) * 0.5
    return c.render(dither=0.3, grain=0.15, seed=310602)


@tex("ceil_grid_exposed", "Bare Ceiling Grid", "ceiling", "urban horror postapoc industrial",
     "ceiling exposed grid tiles missing t-bar suspended frame ducts wires abandoned office", "fc_ceilings")
def ceil_grid_exposed():
    """A drop-ceiling grid with every tile gone: the bare T-bars against the dark, a duct and loose cables above."""
    r = rng(310700)
    c = Canvas("void_dark")
    c.shade = 0.12 + (fbm(3, 3, 310701) - 0.5) * 0.08
    duct = np.abs(wrapd(XX + 0.5, 40)) < 6
    c.paint(duct, "galv_dull")
    c.shade[duct] = (0.25 + cyl(wrapd(XX + 0.5, 40) / 6) * 0.25)[duct]
    for k, y0 in enumerate((14, 50)):
        cab = np.abs(YY - y0 - np.sin(XX / 7.0 + k) * 3) < 0.8
        c.paint(cab, "cable")
        c.shade[cab] = 0.35
    bar = ((XX % 32) < 2) | ((YY % 32) < 2)
    c.paint(bar, "tbar")
    c.shade[bar] = np.where(((XX % 32) == 0) | ((YY % 32) == 0), 0.7, 0.5)[bar]
    tile = (np.abs(wrapd(XX + 0.5, 18)) < 6) & (YY % 32 > 2) & (YY % 32 < 12) & (YY < 32)
    c.paint(tile, "ceil_tile")
    c.shade[tile] = (0.4 + (white(310702) - 0.5) * 0.1)[tile]
    _ = r
    return c.render(dither=0.3, grain=0.2, seed=310703)


@tex("ceil_steel_beams", "Steel Beam Ceiling", "ceiling", "industrial military urban",
     "ceiling steel beams i-beam girders red oxide corrugated metal deck warehouse structure", "fc_ceilings")
def ceil_steel_beams():
    """Red-oxide steel I-beams crossing under a galvanised corrugated deck, rivets along the flanges."""
    c = Canvas("galv_dull")
    rib = (XX % 8)
    c.shade = 0.45 + cyl((rib - 3.5) / 4.0) * 0.3 + (fbm(6, 2, 310801) - 0.5) * 0.08
    beam, lb = fc_beams(c, 32, 8, "red_oxide", 0.5)
    web = beam & (lb >= 3) & (lb <= 4)
    c.shade[web] -= 0.12
    riv = beam & np.isin(lb, (1, 6)) & ((XX % 8) == 4)
    c.shade[riv] += 0.25
    return c.render(dither=0.3, grain=0.2, seed=310802)


@tex("ceil_waffle", "Concrete Waffle Slab", "ceiling", "urban industrial military scifi",
     "ceiling concrete waffle slab coffers grid structural brutalist parking modern", "fc_ceilings")
def ceil_waffle():
    """A cast concrete waffle slab: a grid of deep square pockets between thick ribs, board marks and stains."""
    c = Canvas("ceil_conc")
    lx, ly = XX % 16, YY % 16
    pocket = (lx > 2) & (lx < 14) & (ly > 2) & (ly < 14)
    dd = np.minimum(np.minimum(lx - 2, 14 - lx), np.minimum(ly - 2, 14 - ly))
    c.shade = 0.58 + (fbm(6, 3, 310901) - 0.5) * 0.1
    c.shade[pocket] = (0.38 + np.clip(dd, 0, 4) * 0.02)[pocket]
    c.shade[pocket & ((lx == 3) | (ly == 3))] -= 0.12
    c.shade[pocket & ((lx == 13) | (ly == 13))] += 0.06
    grime(c, 310902, 0.6, 0.25)
    return c.render(dither=0.3, grain=0.25, seed=310903)


@tex("ceil_cable_tray", "Cable Tray Ceiling", "ceiling", "industrial scifi military",
     "ceiling cable tray wiring conduits exposed electrical wires server room utility", "fc_ceilings")
def ceil_cable_tray():
    """Ladder cable trays heaped with black, red and yellow cables, conduits beside them, under a dark slab."""
    r = rng(311000)
    c = Canvas("ceil_conc")
    c.shade = 0.3 + (fbm(4, 3, 311001) - 0.5) * 0.08
    for x0 in (8, 40):
        tray = (XX >= x0) & (XX < x0 + 16)
        rail = tray & ((XX == x0) | (XX == x0 + 15))
        rung = tray & ((YY % 8) == 0)
        names = ("cable", "cable_red", "cable", "cable_yel", "cable")
        for k in range(1, 15):
            m = tray & (XX == x0 + k) & ~rung
            c.paint(m, names[k % 5])
            c.shade[m] = (0.4 + cyl(((XX - x0 - k) * 0 + ((k % 2) - 0.5))) * 0.0 + 0.2 * ((k % 2) == 0) + (fbm(16, 2, 311002 + k) - 0.5) * 0.1)[m]
        c.paint(rail | rung, "cable_tray")
        c.shade[rail | rung] = 0.6
    pipe = np.abs(wrapd(XX + 0.5, 31)) < 2.5
    c.paint(pipe, "conduit_wall")
    c.shade[pipe] = cyl(wrapd(XX + 0.5, 31) / 2.5)[pipe]
    _ = r
    return c.render(dither=0.3, grain=0.2, seed=311003)


@tex("ceil_timber_dark", "Timber and Plaster Ceiling", "ceiling", "medieval horror hunting",
     "ceiling dark timber beams white plaster tudor medieval inn cottage old house", "fc_ceilings")
def ceil_timber_dark():
    """Heavy blackened oak beams with rough white lime plaster between them, adze marks and old cracks."""
    r = rng(311100)
    c = Canvas("plaster")
    c.shade = 0.62 + (fbm(4, 4, 311101) - 0.5) * 0.12
    beam, lb = fc_beams(c, 16, 6, "oak_dark", 0.4)
    adze = beam & (fbm(16, 2, 311102, aspect=(0.25, 4)) > 0.65)
    c.shade[adze] -= 0.1
    for _ in range(3):
        m = crack(r, r.uniform(0, 64), r.uniform(0, 64), 8, r.uniform(0, 3), 0.4, 0)
        c.shade[m & ~beam] -= 0.15
    return c.render(dither=0.3, grain=0.25, seed=311103)


@tex("ceil_logs", "Log Ceiling", "ceiling", "hunting medieval nature",
     "ceiling logs round poles cabin rustic timber chinking hut lodge", "fc_ceilings")
def ceil_logs():
    """Round peeled logs laid side by side overhead, dark chinking between, bark left in strips."""
    c = Canvas("log")
    lx = XX % 16
    t = (lx - 7.5) / 8.0
    c.shade = cyl(t) * 0.7 + 0.1 + (fbm(8, 2, 311201, aspect=(4, 0.25)) - 0.5) * 0.12
    gap = (lx == 0) | (lx == 15)
    c.paint(gap, "chinking")
    c.shade[gap] = 0.3
    bark = ~gap & (fbm(8, 3, 311202, aspect=(4, 0.25)) > 0.68)
    c.paint(bark, "bark")
    return c.render(dither=0.3, grain=0.2, seed=311203)


@tex("ceil_attic", "Attic Rafters", "ceiling", "horror urban hunting",
     "ceiling attic rafters roof insulation boards loft exposed roof structure dusty", "fc_ceilings")
def ceil_attic():
    """Looking up into a loft: rafters with pink insulation stuffed between them and the roof boards above."""
    c = Canvas("pink_insul")
    c.shade = 0.5 + (fbm(8, 4, 311301) - 0.5) * 0.3
    torn = fbm(3, 3, 311302) > 0.66
    c.paint(torn, "lath")
    c.shade[torn] = (0.35 + ((YY % 8) == 0) * -0.15 + (fbm(16, 2, 311303, aspect=(0.25, 4)) - 0.5) * 0.15)[torn]
    beam, lb = fc_beams(c, 16, 4, "wood", 0.5, axis=1)
    c.shade -= np.clip(fbm(2, 3, 311304) - 0.5, 0, 1) * 0.2
    return c.render(dither=0.35, grain=0.25, seed=311305)


@tex("ceil_wood_rotten", "Rotten Wood Ceiling", "ceiling", "horror postapoc hunting",
     "ceiling wood rotten broken boards collapsed holes damaged sagging water stained", "fc_ceilings")
def ceil_wood_rotten():
    """Sagging boards gone soft with rot: water stains, broken ends hanging and holes into the black above."""
    r = rng(311400)
    c = Canvas("ceil_plank")
    sid, gap, butt, row, ly = fc_planks(c, r, 311401, h=8, k=24, turb=9.0, tone=0.08, base=0.45)
    rot = blob_mask(311402, 0.35, 3, 4, jag=0.2)
    c.paint(rot & ~gap, "rot_wood")
    hole = (blob_mask(311403, 0.12, 3, 4) & (row % 2 == 1)) | ragged(r, 20, 44, 6, 3, 12, 0.4)
    c.paint(hole, "void_dark")
    c.shade[hole] = 0.06
    c.shade[dilate(hole) & ~hole] += 0.1
    c.paint(gap & ~hole, "wood_gap")
    return c.render(dither=0.35, grain=0.3, seed=311404)


@tex("ceil_japanese", "Japanese Batten Ceiling", "ceiling", "ancient fantasy",
     "ceiling japanese wooden battens boards traditional pale cedar sao-buchi dojo temple", "fc_ceilings")
def ceil_japanese():
    """Pale cedar boards overlapped across the room, crossed by thin dark battens at even spacing."""
    r = rng(311500)
    c = Canvas("pine")
    g = wood_grain(311501, YY, 20, 10.0)
    c.shade = 0.6 + (g - 0.5) * 0.12 + (fbm(4, 3, 311502) - 0.5) * 0.06
    lap = (YY % 16) == 0
    c.shade[lap] -= 0.15
    bat = (XX % 8) < 2
    c.paint(bat, "timber_dk")
    c.shade[bat] = np.where((XX % 8) == 0, 0.5, 0.35)[bat]
    _ = r
    return c.render(dither=0.25, grain=0.15, seed=311503)


@tex("ceil_carved_wood", "Carved Wooden Ceiling", "ceiling", "medieval fantasy horror",
     "ceiling carved wood panels rosette dark oak decorative wooden panel library manor", "fc_ceilings")
def ceil_carved_wood():
    """Dark oak panels in moulded frames, each carved with a four-petalled rosette."""
    c = Canvas("oak_dark")
    lx, ly = XX % 32, YY % 32
    h = np.zeros((S, S))
    frame = (np.minimum(np.minimum(lx, ly), np.minimum(31 - lx, 31 - ly)))
    h += np.clip(frame, 0, 4) * 0.3
    d = np.hypot(lx - 15.5, ly - 15.5)
    ang = np.arctan2(ly - 15.5, lx - 15.5)
    petal = d < 7 + 2.5 * np.cos(4 * ang)
    h += petal * 0.9 + (d < 2.5) * 0.6
    g = wood_grain(311601, XX, 20, 8.0)
    c.shade = 0.42 + (g - 0.5) * 0.1 + relief(h, 0.45) + h * 0.04
    return c.render(dither=0.3, grain=0.2, seed=311602)


@tex("ceil_beadboard", "Painted Beadboard Ceiling", "ceiling", "urban hunting horror",
     "ceiling beadboard painted wood tongue groove white pale blue porch cottage", "fc_ceilings")
def ceil_beadboard():
    """Narrow tongue-and-groove boards painted pale blue-white, a bead down each one, paint worn at the joints."""
    c = Canvas("beadboard")
    lx = XX % 8
    c.shade = 0.6 + (fbm(4, 3, 311701) - 0.5) * 0.06
    c.shade[lx == 0] = 0.3
    c.shade[lx == 1] += 0.08
    c.shade[lx == 4] -= 0.12
    c.shade[lx == 5] += 0.06
    butt = ((YY == 20) & (XX < 32)) | ((YY == 52) & (XX >= 32))
    c.shade[butt] = 0.35
    c.shade -= np.clip(fbm(3, 3, 311702) - 0.6, 0, 1) * 0.3
    return c.render(dither=0.25, grain=0.15, seed=311703)


@tex("ceil_fresco", "Painted Fresco Ceiling", "ceiling", "ancient medieval fantasy urban",
     "ceiling fresco painted sky clouds mural ornate palace church renaissance border", "fc_ceilings")
def ceil_fresco():
    """A painted sky of soft clouds framed by an ochre border with a red line, crazed and faded with age."""
    r = rng(311800)
    c = Canvas("fresco_blue")
    c.shade = 0.6 + (fbm(2, 3, 311801) - 0.5) * 0.15
    cl = fbm(3, 5, 311802) > 0.58
    c.paint(cl, "cloud")
    c.shade[cl] = (0.6 + (fbm(3, 5, 311802) - 0.58) * 1.2)[cl]
    e = np.minimum(np.minimum(XX, YY), np.minimum(63 - XX, 63 - YY))
    border = e < 5
    c.paint(border, "fresco_ochre")
    c.shade[border] = 0.6
    line = (e == 3)
    c.paint(line, "fresco_red")
    for _ in range(5):
        m = crack(r, r.uniform(0, 64), r.uniform(0, 64), 12, r.uniform(0, 3), 0.4, 0.05)
        c.shade[m] -= 0.12
    c.shade += np.clip(fbm(3, 3, 311803) - 0.6, 0, 1) * 0.3
    return c.render(dither=0.3, grain=0.2, seed=311804)


@tex("ceil_ornate", "Ornate Plaster Ceiling", "ceiling", "urban medieval fantasy horror",
     "ceiling ornate plaster gilded gold rosette medallion moulding luxury palace royal ballroom", "fc_ceilings")
def ceil_ornate():
    """White plaster with gilded mouldings: a square frame, an egg-and-dart band and a gold rosette in the middle."""
    c = Canvas("ceil_white")
    e = np.minimum(np.minimum(XX, YY), np.minimum(63 - XX, 63 - YY))
    h = np.zeros((S, S))
    h += ((e >= 2) & (e < 5)) * 1.0 + ((e >= 6) & (e < 8) & (((XX + YY) % 3) == 0)) * 0.7
    d = np.hypot(XX - 31.5, YY - 31.5)
    ang = np.arctan2(YY - 31.5, XX - 31.5)
    ros = d < 9 + 2 * np.cos(8 * ang)
    h += ros * 1.0 + (d < 3) * 0.8
    c.shade = 0.62 + relief(h, 0.35) + (fbm(4, 3, 311901) - 0.5) * 0.05
    gold = ((e >= 2) & (e < 5)) | (ros & (d > 5))
    c.paint(gold, "glaze_gold")
    c.shade[gold] = (0.55 + relief(h, 0.5))[gold]
    return c.render(dither=0.25, grain=0.15, seed=311902)


@tex("ceil_mosaic", "Gold Mosaic Ceiling", "ceiling", "ancient medieval fantasy",
     "ceiling mosaic gold tesserae byzantine church dome glittering ancient ornate blue band", "fc_ceilings")
def ceil_mosaic():
    """Glittering gold tesserae, each set at a slightly different angle, crossed by a band of blue and white."""
    r = rng(312000)
    c = Canvas("glaze_gold")
    gx, gy = XX // 3, YY // 3
    tone = r.normal(0, 0.1, 22 * 22)[(gy % 22) * 22 + gx % 22]
    face = ((XX % 3) < 2) & ((YY % 3) < 2)
    c.shade = np.where(face, 0.58 + tone, 0.25)
    band = (np.abs(wrapd(YY + 0.5, 32)) < 5)
    c.paint(band & face, "glaze_lapis")
    diam = band & (np.abs(wrapd(XX + 0.5, 8)) + np.abs(wrapd(YY + 0.5, 32)) < 3.5) & face
    c.paint(diam, "tile_white")
    c.shade[white(312001) < 0.04] += 0.25
    return c.render(dither=0.2, grain=0.15, seed=312002)


@tex("ceil_runes", "Rune-Carved Vault", "ceiling", "fantasy medieval horror",
     "ceiling runes carved glowing stone vault magic enchanted arcane dungeon", "fc_ceilings")
def ceil_runes():
    """Dark vault stones with a band of runes carved across them, glowing a cold blue."""
    r = rng(312100)
    c = Canvas("rune_stone")
    bid, ux, uy, bw, bh, n = course_layout(r, (16, 16, 16, 16), (16, 24, 32))
    face, ed = block_faces(ux, uy, bw, bh, mortar=1)
    dress_stone(c, r, 312101, bid, n, face, ed, base=0.42, tone=0.05, chip=0.5)
    pen = Pen()
    for k in range(8):
        x0, y0 = k * 8 + 1, 26
        for _ in range(2):
            a = r.choice([0, math.pi / 2, math.pi / 4, -math.pi / 4])
            xs, ys = x0 + r.uniform(0, 4), y0 + r.uniform(0, 8)
            pen.line([(xs, ys), (xs + math.cos(a) * 5, ys + math.sin(a) * 5)])
    rune = pen.mask() & face
    c.paint(rune, "rune_glow")
    c.shade[rune] = 0.75
    return c.render(dither=0.3, grain=0.2, seed=312102)


@tex("ceil_crystal", "Crystal Cavern Ceiling", "ceiling", "fantasy nature scifi",
     "ceiling crystal cavern cave glowing crystals clusters gems underground magic", "fc_ceilings")
def ceil_crystal():
    """Dark cave rock overhead, split by clusters of glowing violet and cyan crystals."""
    r = rng(312200)
    c = Canvas("cave_rock")
    c.shade = 0.3 + (fbm(4, 4, 312201) - 0.5) * 0.25
    cid, d1, d2 = voronoi(6, 6, 312202, jitter=0.9)
    c.shade += relief(np.clip((d2 - d1) / 6, 0, 1), 0.6)
    pen = Pen()
    for _ in range(6):
        cx, cy = r.uniform(0, 64), r.uniform(0, 64)
        for _ in range(4):
            a, L = r.uniform(0, 2 * math.pi), r.uniform(4, 9)
            w = r.uniform(1.2, 2.2)
            px, py = math.cos(a + 1.57) * w, math.sin(a + 1.57) * w
            pen.poly([(cx + px, cy + py), (cx - px, cy - py), (cx + math.cos(a) * L, cy + math.sin(a) * L)])
    cr = pen.mask()
    viol = cr & (fbm(4, 2, 312203) > 0.5)
    c.paint(viol, "crystal_violet")
    c.paint(cr & ~viol, "crystal_cyan")
    c.shade[cr] = (0.5 + relief(cr.astype(float), 1.5) + (white(312204) - 0.5) * 0.15)[cr]
    c.shade += emboss(cr, 0, 0, cast=0.2) * ~cr
    return c.render(dither=0.3, grain=0.2, seed=312205)


@tex("ceil_dwarven", "Dwarven Stone Ceiling", "ceiling", "fantasy medieval",
     "ceiling dwarven dwarf stone ribbed angular gold inlay hall underground carved granite", "fc_ceilings")
def ceil_dwarven():
    """Dark granite cut into stepped angular ribs, the edges picked out with lines of dull gold."""
    c = Canvas("granite_dk")
    lx = XX % 32
    v = np.abs(lx - 15.5)
    step = (v // 4).astype(int)
    c.shade = 0.7 - step * 0.12 + (fbm(6, 3, 312301) - 0.5) * 0.08
    edge = (v % 4) < 1
    c.shade[edge] -= 0.15
    c.shade[(YY % 32) == 0] = 0.1
    gold = (np.abs(v - 10) < 0.6) & ((YY % 32) != 0)
    c.paint(gold, "brass")
    c.shade[gold] = 0.6
    return c.render(dither=0.3, grain=0.2, seed=312302)


@tex("ceil_inscriptions", "Inscribed Stone Ceiling", "ceiling", "ancient fantasy medieval",
     "ceiling inscriptions ancient carved hieroglyphs glyphs sandstone tomb temple writing", "fc_ceilings")
def ceil_inscriptions():
    """Sandstone slabs carved with bands of ancient glyphs between ruled lines, worn and dusty."""
    r = rng(312400)
    c = Canvas("sandstone")
    c.shade = 0.58 + (fbm(4, 4, 312401) - 0.5) * 0.12
    ruled = (YY % 16) == 0
    c.shade[ruled] -= 0.2
    pen = Pen()
    for row in range(4):
        for k in range(8):
            glyph(pen, int(r.integers(0, 12)), k * 8 + 1, row * 16 + 4, 6)
    g = pen.mask()
    c.shade[g] -= 0.18
    c.shade[shift(g, 1, 1) & ~g] += 0.08
    c.shade[(XX % 64) == 0] -= 0.15
    specks(c, 312402, 0.04, 0.12)
    return c.render(dither=0.3, grain=0.2, seed=312403)


@tex("ceil_scifi_hex", "Hexagonal Sci-Fi Ceiling", "ceiling", "scifi",
     "ceiling sci-fi hexagonal hex panels futuristic grey lit panels spaceship", "fc_ceilings")
def ceil_scifi_hex():
    """Pale grey hexagonal ceiling panels with dark seams, every few lit from behind."""
    c = Canvas("scifi_light")
    cid, d1, d2 = fc_cells(fc_hex_points(4, 4))
    e = d2 - d1
    c.shade = 0.55 + np.clip(e / 6, 0, 1) * 0.1
    c.shade[e < 1.2] = 0.15
    lit = (np.isin(cid, (1, 6, 11, 12))) & (e >= 2.5)
    c.paint(lit, "glow_white")
    c.shade[lit] = 0.8
    return c.render(dither=0.25, grain=0.1, seed=312501)


@tex("ceil_machinery", "Exposed Machinery Ceiling", "ceiling", "scifi industrial horror",
     "ceiling machinery mechanical exposed pistons gears cables pipes sci-fi engine", "fc_ceilings")
def ceil_machinery():
    """Machinery overhead: a geared drum, pistons in their cylinders, pipes and bundled cables."""
    c = Canvas("scifi_dark")
    c.shade = 0.3 + (fbm(4, 3, 312601) - 0.5) * 0.1
    d = np.hypot(wrapd(XX + 0.5, 20), wrapd(YY + 0.5, 20))
    ang = np.arctan2(wrapd(YY + 0.5, 20), wrapd(XX + 0.5, 20))
    gear = d < 11 + (np.cos(ang * 10) > 0) * 2
    c.paint(gear, "steel")
    c.shade[gear] = (0.45 + relief(gear.astype(float), 1.2) - (d < 4) * 0.2)[gear]
    for x0 in (40, 50):
        cylm = (np.abs(XX - x0) < 3) & (YY > 4) & (YY < 30)
        rod = (np.abs(XX - x0) < 1) & (YY >= 30) & (YY < 44)
        c.paint(cylm, "steel")
        c.shade[cylm] = cyl((XX - x0) / 3.0)[cylm]
        c.paint(rod, "chrome")
        c.shade[rod] = 0.7
    for y0, name in ((50, "pipe_red"), (58, "pipe_yellow")):
        p = np.abs(wrapd(YY + 0.5, y0)) < 2.5
        c.paint(p, name)
        c.shade[p] = cyl(wrapd(YY + 0.5, y0) / 2.5)[p]
    return c.render(dither=0.3, grain=0.2, seed=312602)


@tex("ceil_light_strips", "Light Strip Ceiling", "ceiling", "scifi urban",
     "ceiling light strips led linear futuristic glowing white lines panels modern corridor", "fc_ceilings")
def ceil_light_strips():
    """Dark grey panels crossed by long white light strips set in recessed channels."""
    c = Canvas("scifi_dark")
    c.shade = 0.45 + (fbm(6, 2, 312701) - 0.5) * 0.05
    c.shade[(XX % 32) == 0] = 0.2
    lx = YY % 16
    chan = (lx >= 6) & (lx <= 9)
    c.shade[chan] = 0.2
    strip = (lx >= 7) & (lx <= 8)
    c.paint(strip, "glow_white")
    c.shade[strip] = 0.85
    c.shade[(lx == 5) | (lx == 10)] += 0.08
    return c.render(dither=0.2, grain=0.1, seed=312702)


@tex("ceil_neon", "Neon Tube Ceiling", "ceiling", "scifi urban horror",
     "ceiling neon tubes cyberpunk pink cyan cables dark club bar city", "fc_ceilings")
def ceil_neon():
    """A dark ceiling strung with sagging cables and bent pink and cyan neon tubes."""
    c = Canvas("scifi_dark")
    c.shade = 0.25 + (fbm(4, 3, 312801) - 0.5) * 0.1
    for k, y0 in enumerate((10, 40)):
        cab = np.abs(YY - y0 - 4 * np.sin(2 * np.pi * XX / 64 + k)) < 0.8
        c.paint(cab, "cable")
        c.shade[cab] = 0.3
    pink = np.abs(wrapd(YY + 0.5, 22) - 3 * np.sign(np.sin(2 * np.pi * XX / 32))) < 1.0
    cyan = np.abs(wrapd(XX + 0.5, 48)) < 1.0
    for m, name in ((pink, "neon_pink"), (cyan, "glow_cyan")):
        c.paint(m, name)
        c.shade[m] = 0.9
        halo = dilate(dilate(m)) & ~m
        c.shade[halo] += 0.15
    return c.render(dither=0.25, grain=0.15, seed=312802)


@tex("ceil_cleanroom", "Cleanroom Filter Ceiling", "ceiling", "scifi industrial",
     "ceiling cleanroom hepa filter grid sterile white high tech lab laminar air", "fc_ceilings")
def ceil_cleanroom():
    """A white grid of filter units, fine mesh faces breathing clean air down, one light panel in each row."""
    c = Canvas("hepa")
    lx, ly = XX % 32, YY % 32
    frame = (lx < 2) | (ly < 2)
    c.shade = np.where(frame, 0.75, 0.5 + (((XX % 2) == 0) | ((YY % 2) == 0)) * 0.14)
    c.paint(frame, "lab_white")
    lightp = (~frame) & ((XX // 32) == 0) & ((YY // 32) == 1)
    c.paint(lightp, "glow_white")
    c.shade[lightp] = 0.8
    return c.render(dither=0.2, grain=0.1, seed=312901)


@tex("ceil_conduit", "Energy Conduit Ceiling", "ceiling", "scifi",
     "ceiling energy conduit glowing pipes power plasma sci-fi reactor cables", "fc_ceilings")
def ceil_conduit():
    """Dark panels with thick conduits running across, glowing with energy through ribbed windows."""
    c = Canvas("scifi_dark")
    pid, lx, ly, face = panel_grid(c, 32, 32, 0.1, 0.06, 313001, 0.03)
    c.shade -= 0.1
    for y0 in (16, 48):
        t = wrapd(YY + 0.5, y0) / 4.0
        p = np.abs(t) < 1
        c.paint(p, "steel")
        c.shade[p] = cyl(t)[p]
        win = (np.abs(t) < 0.5) & ((XX % 8) < 5)
        c.paint(win, "energy")
        c.shade[win] = 0.85
    return c.render(dither=0.25, grain=0.15, seed=313002)


@tex("ceil_station", "Space Station Ceiling", "ceiling", "scifi military",
     "ceiling space station white panels ribs handholds vents modular orbital", "fc_ceilings")
def ceil_station():
    """Off-white curved panels between structural ribs, with handrails, a vent grille and stencilled labels."""
    c = Canvas("station")
    c.shade = 0.6 + (fbm(6, 2, 313101) - 0.5) * 0.05
    rib, lb = fc_beams(c, 32, 4, "steel", 0.45)
    rail = (np.abs(wrapd(XX + 0.5, 16)) < 1) & (lb > 8) & (lb < 28)
    c.paint(rail, "safety_orange")
    c.shade[rail] = 0.6
    vent = (np.abs(wrapd(XX + 0.5, 46)) < 6) & (lb > 12) & (lb < 22)
    c.shade[vent & ((YY % 2) == 0)] = 0.25
    lab = (np.abs(wrapd(XX + 0.5, 34)) < 4) & (lb == 10)
    c.shade[lab] = 0.3
    return c.render(dither=0.2, grain=0.1, seed=313102)


@tex("ceil_alien_metal", "Alien Architecture Ceiling", "ceiling", "scifi horror",
     "ceiling alien architecture metal ribs bronze green glyphs otherworldly structure", "fc_ceilings")
def ceil_alien_metal():
    """Iridescent bronze-green ribs that branch and rejoin overhead, glyphs glowing in the hollows."""
    r = rng(313200)
    c = Canvas("alien_metal")
    cid, d1, d2 = voronoi(3, 3, 313201, jitter=0.8, warp=8.0)
    e = d2 - d1
    rib = e < 4
    c.shade = np.where(rib, 0.55 + cyl(e / 4 - 0.5) * 0.3 - 0.2, 0.2 + (fbm(6, 2, 313202) - 0.5) * 0.1)
    pen = Pen()
    for _ in range(5):
        x, y = r.uniform(0, 64), r.uniform(0, 64)
        pen.ellipse(x - 2, y - 2, x + 2, y + 2)
    g = pen.mask() & ~erode(pen.mask()) & ~rib
    c.paint(g, "alien_glow")
    c.shade[g] = 0.7
    return c.render(dither=0.3, grain=0.15, seed=313203)


@tex("ceil_roots", "Root-Choked Ceiling", "ceiling", "nature horror fantasy prehistoric",
     "ceiling roots hanging earth soil overgrown cave burrow tunnel organic", "fc_ceilings")
def ceil_roots():
    """Dark earth overhead, threaded with tangled roots that hang and knot together."""
    r = rng(313300)
    c = Canvas("earth")
    c.shade = 0.2 + (fbm(4, 4, 313301) - 0.5) * 0.15
    pen = Pen()
    for _ in range(12):
        x, y = r.uniform(0, 64), r.uniform(0, 64)
        pts = [(x, y)]
        a = r.uniform(0, 2 * math.pi)
        for _ in range(6):
            a += r.normal(0, 0.5)
            x, y = x + math.cos(a) * 4, y + math.sin(a) * 4
            pts.append((x, y))
        pen.line(pts, width=int(r.integers(1, 3)))
    root = pen.mask()
    c.paint(root, "root")
    c.shade[root] = (0.65 + (white(313302) - 0.5) * 0.2)[root]
    c.shade += emboss(root, 0.1, 0.05, 0.2) * ~root
    return c.render(dither=0.3, grain=0.25, seed=313303)


@tex("ceil_webs", "Cobwebbed Beams", "ceiling", "horror medieval fantasy",
     "ceiling cobwebs spider webs beams dusty abandoned haunted dark wood", "fc_ceilings")
def ceil_webs():
    """Dark beams under old boards, every corner between them sagging with thick grey cobwebs."""
    c = Canvas("ceil_plank")
    c.shade = 0.3 + (fbm(8, 2, 313401, aspect=(4, 0.25)) - 0.5) * 0.1
    beam, lb = fc_beams(c, 32, 6, "oak_dark", 0.35, axis=1)
    web = np.zeros((S, S), bool)
    lx = XX % 32
    for k in range(1, 6):
        web |= (np.abs(np.hypot(lx - 6, (YY % 32)) - k * 4) < 0.5) & (lx > 6) & (lx < 30)
    for a in np.linspace(0.1, 1.4, 5):
        web |= (np.abs((YY % 32) - np.tan(a) * (lx - 6)) < 0.6) & (lx > 6) & (lx < 28)
    web &= (white(313402) < 0.8) & ~beam
    c.paint(web, "ash")
    c.shade[web] = 0.7
    return c.render(dither=0.3, grain=0.2, seed=313403)


@tex("ceil_infested", "Infested Ceiling", "ceiling", "scifi horror",
     "ceiling alien infestation resin hive pods eggs metal panels overgrown organic", "fc_ceilings")
def ceil_infested():
    """Metal ceiling panels half swallowed by ridged alien resin, glowing egg pods clustered in it."""
    r = rng(313500)
    c = Canvas("ind_panel")
    pid, lx, ly, face = panel_grid(c, 32, 32, 0.12, 0.08, 313501, 0.03)
    res = fbm(3, 4, 313502) > 0.45
    c.paint(res, "membrane")
    c.shade[res] = (0.35 + np.sin(fbm(8, 3, 313503) * 20) * 0.1)[res]
    for _ in range(5):
        x, y = r.uniform(0, 64), r.uniform(0, 64)
        if not res[int(y), int(x)]:
            continue
        pod = np.hypot(wrapd(XX + 0.5, x), wrapd(YY + 0.5, y) * 0.8) < 3
        c.paint(pod, "alien_glow")
        c.shade[pod] = (0.7 - np.hypot(wrapd(XX + 0.5, x), wrapd(YY + 0.5, y)) * 0.08)[pod]
    return c.render(dither=0.3, grain=0.2, seed=313504)


@tex("ceil_contaminated", "Contaminated Lab Ceiling", "ceiling", "scifi horror industrial",
     "ceiling lab contaminated ooze dripping green stains toxic panels laboratory", "fc_ceilings")
def ceil_contaminated():
    """White lab ceiling panels stained and dripping with green ooze that seeps from the joints."""
    r = rng(313600)
    c = Canvas("lab_white")
    pid, lx, ly, face = panel_grid(c, 32, 32, 0.3, 0.05, 313601, 0.02)
    c.shade += 0.1
    seep = np.zeros((S, S))
    for _ in range(10):
        streak(seep, r, r.uniform(0, 64), r.choice([0, 32]), int(r.integers(6, 20)), 1, 1.0, 0.05)
    ooze = (seep > 0.3) | (blob_mask(313602, 0.08, 3, 4) & ~face)
    c.paint(ooze, "toxic_mud")
    c.shade[ooze] = 0.5
    stain = dilate(dilate(ooze)) & ~ooze
    c.paint(stain, "contam")
    return c.render(dither=0.25, grain=0.15, seed=313603)


@tex("ceil_occult", "Occult Markings Ceiling", "ceiling", "horror fantasy",
     "ceiling occult supernatural markings symbols circle blood scrawled ritual cult", "fc_ceilings")
def ceil_occult():
    """Stained plaster daubed overhead with a dark red ritual circle, a pentagram and scrawled signs."""
    r = rng(313700)
    c = Canvas("plaster_grim")
    c.shade = 0.55 + (fbm(3, 4, 313701) - 0.5) * 0.15
    d = np.hypot(wrapd(XX + 0.5, 32), wrapd(YY + 0.5, 32))
    pen = Pen()
    pts = [(32 + math.cos(-math.pi / 2 + k * 4 * math.pi / 5) * 17, 32 + math.sin(-math.pi / 2 + k * 4 * math.pi / 5) * 17) for k in range(6)]
    pen.line(pts, width=1)
    for k in range(6):
        a = k * math.pi / 3 + 0.3
        glyph(pen, int(r.integers(0, 12)), 32 + math.cos(a) * 26 - 3, 32 + math.sin(a) * 26 - 3, 6)
    m = pen.mask() | (np.abs(d - 19) < 0.9)
    m &= white(313702) < 0.9
    c.paint(m, "ink_red")
    c.shade[m] = 0.4
    return c.render(dither=0.3, grain=0.25, seed=313703)


@tex("ceil_bullet", "Shot-Up Concrete Ceiling", "ceiling", "military urban postapoc horror",
     "ceiling bullet holes damage explosion blast scorched concrete firefight battle", "fc_ceilings")
def ceil_bullet():
    """A concrete soffit chewed by gunfire and a blast: scattered bullet strikes, a scorched crater and cracks."""
    r = rng(313800)
    c = Canvas("ceil_conc")
    plain_noise(c, 313801, 0.55, 0.15, 0.06)
    scorch(c, 44, 40, 14, 12, 313802, 0.45, "soot")
    crater = ragged(r, 44, 40, 5, 4, 14, 0.4)
    c.shade[crater] = 0.2
    for _ in range(5):
        a = r.uniform(0, 2 * math.pi)
        m = crack(r, 44 + math.cos(a) * 5, 40 + math.sin(a) * 4, int(r.integers(6, 14)), a, 0.3, 0.05)
        draw_crack(c, m & ~crater, 0.25, 0.05)
    for _ in range(9):
        bullet_hole(c, r, r.uniform(0, 64), r.uniform(0, 30), None, r.uniform(0.7, 1.0))
    return c.render(dither=0.35, grain=0.25, seed=313803)


@tex("wall_neon", "Neon Panel Wall", "wall", "scifi urban horror",
     "wall neon cyberpunk tubes pink cyan dark panels cables city club signage", "fc_sets")
def wall_neon():
    """Dark ribbed metal panels with pink and cyan neon tubes bent along them, cables and grime."""
    c = Canvas("scifi_dark")
    pid, lx, ly, face = panel_grid(c, 32, 64, 0.1, 0.06, 314001, 0.03)
    c.shade -= 0.12
    c.shade += ((XX % 4) == 0) * 0.05
    pink = ((np.abs(YY - 16) < 1) | ((np.abs(XX % 32 - 6) < 1) & (YY > 16) & (YY < 40))) & (XX % 32 < 26) & (XX % 32 >= 6)
    cyan = (np.abs(YY - 46) < 1) & ((XX % 32) > 8)
    for m, name in ((pink, "neon_pink"), (cyan, "glow_cyan")):
        c.paint(m, name)
        c.shade[m] = 0.9
        c.shade[dilate(dilate(m)) & ~m] += 0.12
    cab = np.abs(XX - 60 - np.sin(YY / 9.0) * 1.5) < 1
    c.paint(cab, "cable")
    c.shade[cab] = 0.35
    grime(c, 314002, 0.6, 0.2)
    return c.render(dither=0.25, grain=0.15, seed=314003)


@tex("trim_neon", "Neon-Edged Step", "trim", "scifi urban",
     "stairs step neon edge cyberpunk pink light strip dark riser", "fc_sets")
def trim_neon():
    """A black stair riser with a pink neon strip under the nosing and a scuffed metal tread edge."""
    r = rng(314100)
    c = Canvas("scifi_dark")
    c.shade = 0.3 + (fbm(6, 2, 314101) - 0.5) * 0.08
    nose = YY < 8
    c.paint(nose, "steel")
    c.shade[nose] = (0.7 - YY * 0.04)[nose]
    strip = (YY >= 9) & (YY <= 10)
    c.paint(strip, "neon_pink")
    c.shade[strip] = 0.9
    c.shade[(YY >= 11) & (YY <= 14)] += 0.1
    scratches(c, r, 8, 0.1, mask=nose)
    return c.render(dither=0.25, grain=0.15, seed=314102)


@tex("trim_alien", "Chitin Step", "trim", "scifi horror",
     "stairs step alien chitin organic ridged bone hive riser", "fc_sets")
def trim_alien():
    """A step grown rather than built: a ridged chitin lip over a riser of ribbed, glistening resin."""
    c = Canvas("alien_flesh")
    c.shade = 0.35 + cyl(((YY - 10) % 6 - 2.5) / 3.0) * 0.3 + (fbm(4, 2, 314201) - 0.5) * 0.1
    lip = YY < 10
    c.paint(lip, "alien_bone")
    c.shade[lip] = (cyl(((XX % 8) - 3.5) / 4.0) * 0.6 + 0.2 - np.clip(YY - 6, 0, 4) * 0.08 + (fbm(8, 2, 314202) - 0.5) * 0.08)[lip]
    c.shade[lip & ((XX % 8) == 0)] = 0.1
    c.shade[YY == 10] = 0.08
    return c.render(dither=0.3, grain=0.2, seed=314204)


@tex("trim_rock", "Rough Rock Step", "trim", "prehistoric nature ancient fantasy",
     "stairs step rock rough cut stone natural cave cliff path primitive", "fc_sets")
def trim_rock():
    """A step hacked out of bare rock: an uneven worn edge over a fractured face with grit in the cracks."""
    r = rng(314300)
    c = Canvas("rock")
    c.shade = 0.45 + (fbm(4, 4, 314301) - 0.5) * 0.25
    edge = YY < 8 + (fbm(4, 2, 314302)[0] * 4).astype(int)[XX]
    c.shade[edge] += 0.15
    c.shade[~edge & shift(edge, 1, 0)] = 0.12
    for _ in range(4):
        m = crack(r, r.uniform(0, 64), r.uniform(14, 60), int(r.integers(8, 16)), r.uniform(1, 2), 0.4, 0.05)
        draw_crack(c, m, 0.3, 0.05)
    return c.render(dither=0.35, grain=0.25, seed=314303)


@tex("trim_broken", "Broken Concrete Step", "trim", "postapoc urban military horror",
     "stairs step broken concrete rebar chipped damaged ruined", "fc_sets")
def trim_broken():
    """A concrete step with its nosing broken away, bent rebar sticking out of the break."""
    r = rng(314400)
    c = Canvas("concrete")
    plain_noise(c, 314401, 0.5, 0.15, 0.06)
    nose = YY < 8
    c.shade[nose] += 0.12
    brk = ragged(r, 34, 4, 14, 8, 16, 0.4) & (YY < 14)
    c.shade[brk] = (0.3 + (white(314402) - 0.5) * 0.2)[brk]
    bars = brk & (((XX % 9) == 2)) & (YY > 1)
    c.paint(bars, "rebar")
    c.shade[bars] = 0.55
    c.shade[YY == 8] -= 0.15
    specks(c, 314403, 0.05, 0.12)
    return c.render(dither=0.35, grain=0.25, seed=314404)


@tex("trim_marble", "Marble Step", "trim", "urban ancient medieval fantasy",
     "stairs step marble polished white luxury grand staircase palace hotel", "fc_sets")
def trim_marble():
    """A polished white marble step: a rounded bullnose catching the light over a veined riser."""
    c = Canvas("marble_w")
    vein, halo = marble(314501, 1, 2, 4.0, 0.45)
    c.shade = 0.62 - halo * 0.08
    c.shade[vein] -= 0.15
    nose = YY < 8
    prof = np.array((0.6, 0.78, 0.85, 0.8, 0.72, 0.62, 0.5, 0.35))
    c.shade[nose] = prof[np.clip(YY, 0, 7)][nose]
    c.shade[YY == 8] = 0.2
    fc_sheen(c, 0.08, 6)
    return c.render(dither=0.25, grain=0.1, seed=314502)


# ===========================================================================
# Floor and ceiling library, part D: a sterile white epoxy floor (the owner's
# example "sterile white epoxy" for a laboratory).
# ===========================================================================

PAL.update({
    "epoxy_white": ramp("7c868c 98a2a8 b2bcc0 c8d0d4 dae2e4 e8eeee f2f6f6", 8),
    "epoxy_fleck": ramp("4a565e 5e6a72 74808a 8a96a0", 4),
})


@tex("floor_epoxy_white", "Sterile White Epoxy", "floor", "scifi industrial urban",
     "epoxy resin white sterile seamless glossy poured clean cleanroom lab laboratory hospital pharmaceutical",
     "fc_floors")
def floor_epoxy_white():
    """A poured white resin floor with no joints: faint cloudiness, a fine anti-slip quartz fleck, the long
    soft reflection of a ceiling light panel and a few grey cart-wheel scuffs."""
    r = rng(306001)
    c = Canvas("epoxy_white")
    c.shade = 0.6 + (fbm(2, 4, 306002) - 0.5) * 0.07 + (fbm(16, 2, 306003) - 0.5) * 0.02
    # the reflection of a light panel: a long soft oval, a little broken by the surface
    dx = wrapd(XX + 0.5, 22) / 15.0
    dy = wrapd(YY + 0.5, 42) / 4.5
    glow = np.exp(-(dx ** 2 + dy ** 2) ** 1.5)
    c.shade += glow * (0.14 + (fbm(8, 2, 306004) - 0.5) * 0.06)
    # anti-slip quartz: sparse dark-grey flecks, a few blue-grey
    fl = white(306005)
    dark = fl < 0.009
    c.paint(dark, "epoxy_fleck")
    c.shade[dark] = 0.62
    c.shade[(fl > 0.996)] -= 0.1
    # cart-wheel scuffs: faint grey arcs
    for _ in range(3):
        cx, cy = r.integers(0, S, 2)
        rad, a0 = r.uniform(10, 22), r.uniform(0, 2 * math.pi)
        for t in np.linspace(a0, a0 + r.uniform(0.6, 1.1), 40):
            x, y = int(cx + math.cos(t) * rad) % S, int(cy + math.sin(t) * rad) % S
            c.shade[y, x] -= 0.05
    return c.render(dither=0.15, grain=0.06, seed=306006)


# ==== registration of the expansion library (keep this block last) ====

TEXTURES += [(t[0], t[1], t[2], t[3]) for t in LIB]
META.update({t[0]: (t[4], t[5]) for t in LIB})
SETS = {}
for _t in LIB:
    SETS.setdefault(_t[6], []).append(_t[0])


if __name__ == "__main__":
    main()
