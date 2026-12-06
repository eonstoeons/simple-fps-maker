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

PACKS = ("industrial", "military", "scifi", "horror", "urban", "nature", "classic")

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
    contact_sheet(images, OUT_DIR / "contact_sheet.png")
    print(f"wrote {len(meta)} textures to {TEX_DIR}")
    print(f"wrote {OUT_DIR / 'contact_sheet.png'}")


if __name__ == "__main__":
    main()
