#!/usr/bin/env python3
"""Floor and ceiling details for Simple FPS Maker (props pack "props-surfaces").

Paints original 64x64 pixel-art props in code, with the palettes and helpers of
tools/art/textures.py: flat floor markings and damage (mount "floor", drawn flat
on the floor), things that hang from the ceiling (mount "ceiling": the top of
the picture touches the ceiling) and marks flat on the ceiling (mount "ceiling_flat":
stains, cracks, scorch, mould, blood, an inscription). Nothing is imported from
outside the project.

Outputs (paths relative to the project root):
  src/assets/builtin/props/props-surfaces.json
  src/assets/builtin/props/props-surfaces/<id>.png   (RGBA, alpha is on or off)

Seeded, so running it again writes the same files. Run from the project root:
  python tools/art/surfaces.py
"""
import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import textures as T  # noqa: E402

S, XX, YY = T.S, T.XX, T.YY
ROOT = Path(__file__).resolve().parents[2]
PACK = "props-surfaces"
OUT = ROOT / "src" / "assets" / "builtin" / "props"
PROPS = []

T.PAL.update({
    "glow_paint": T.ramp("1c4a2a 2a6a3c 3e8c50 58ac68 7cc884", 6),
    "smoke_white": T.ramp("6a6c6a 8a8c88 a8aaa4 c0c2bc cfd1ca", 6),
})

# 5 x 5 letters for painted words (1 = paint).
FONT = {
    "E": ["11111", "10000", "11110", "10000", "11111"],
    "X": ["10001", "01010", "00100", "01010", "10001"],
    "I": ["111", "010", "010", "010", "111"],
    "T": ["11111", "00100", "00100", "00100", "00100"],
}


def prop(pid, name, group, mount, size, tags, packs, light=None, tiles=1):
    def deco(fn):
        PROPS.append(dict(id=pid, name=name, group=group, mount=mount, size=size, tags=tags.split(),
                          packs=packs.split(), light=light, tiles=tiles, fn=fn))
        return fn
    return deco


def word(text, x, y, k=1):
    """Mask of a word in the 5 x 5 letters at (x, y), each pixel k x k."""
    m = np.zeros((S, S), bool)
    for ch in text:
        rows = FONT[ch]
        for j, row in enumerate(rows):
            for i, v in enumerate(row):
                if v == "1":
                    m[y + j * k:y + (j + 1) * k, x + i * k:x + (i + 1) * k] = True
        x += (len(rows[0]) + 1) * k
    return m


def disk(cx, cy, r):
    return np.hypot(XX + 0.5 - cx, YY + 0.5 - cy) < r


def box(x0, y0, x1, y1):
    return (XX >= x0) & (XX < x1) & (YY >= y0) & (YY < y1)


def worn(m, seed, level=0.82):
    """Paint that has worn away in spots."""
    return m & ~(T.fbm(8, 3, seed) + (T.white(seed + 1) - 0.5) * 0.3 > level)


def finish(c, alpha, seed, dither=0.3, grain=0.15):
    img = T.grade(c.render(dither=dither, grain=grain, seed=seed))
    a = np.where(alpha, 255, 0).astype(np.uint8)
    return np.dstack([img, a])


# ------------------------------------------------------------------ floor details

@prop("vent_grille_floor", "Floor vent grille", "Floor details", "floor", 0.6,
      "vent grille floor air duct slats steel register heating", "urban industrial scifi horror")
def vent_grille_floor():
    c = T.Canvas("steel")
    a = box(8, 8, 56, 56)
    c.shade = 0.55 + (T.fbm(6, 2, 400001) - 0.5) * 0.1
    inner = box(12, 12, 52, 52)
    slot = inner & ((YY % 4) < 2)
    c.paint(slot, "void_dark")
    c.shade[slot] = 0.08
    c.shade[inner & ((YY % 4) == 2)] = 0.75
    c.shade[box(8, 8, 56, 9) | box(8, 8, 9, 56)] = 0.75
    c.shade[box(8, 55, 56, 56) | box(55, 8, 56, 56)] = 0.3
    for x, y in ((10, 10), (53, 10), (10, 53), (53, 53)):
        c.shade[disk(x + 0.5, y + 0.5, 1.2)] = 0.9
    return finish(c, a, 400002)


@prop("hatch_floor", "Floor hatch", "Floor details", "floor", 1,
      "hatch trapdoor access panel floor steel hinge handle maintenance hazard", "industrial military scifi urban")
def hatch_floor():
    c = T.Canvas("steel_plate")
    a = box(4, 4, 60, 60)
    c.shade = 0.5 + (T.fbm(6, 2, 400101) - 0.5) * 0.1
    border = a & ~box(9, 9, 55, 55)
    T.hazard_paint(c, border, 400102, 8, 0.85)
    face = box(10, 10, 54, 54)
    dia = face & ((((XX + YY * 2) % 8) == 0) | (((XX - YY * 2) % 8) == 0))
    c.shade[dia] += 0.14
    c.shade[box(9, 9, 55, 10) | box(9, 9, 10, 55)] = 0.2
    hinge = box(14, 11, 22, 15) | box(42, 11, 50, 15)
    c.shade[hinge] = 0.75
    handle = box(26, 44, 38, 48)
    c.paint(handle, "void_dark")
    c.shade[handle] = 0.1
    c.shade[box(28, 45, 36, 46)] = 0.6
    return finish(c, a, 400103)


@prop("trapdoor_wood", "Wooden trapdoor", "Floor details", "floor", 1,
      "trapdoor hatch wooden planks iron straps ring cellar medieval floor", "medieval horror fantasy hunting")
def trapdoor_wood():
    c = T.Canvas("oak_dark")
    a = box(6, 6, 58, 58)
    lx = (XX - 6) % 13
    g = T.wood_grain(400201, XX, 20, 8.0)
    c.shade = 0.5 + (g - 0.5) * 0.12 + (T.fbm(8, 2, 400202) - 0.5) * 0.08
    c.shade[a & (lx == 0)] = 0.15
    strap = a & ((np.abs(YY - 16) < 3) | (np.abs(YY - 46) < 3))
    c.paint(strap, "iron_black")
    c.shade[strap] = 0.45
    c.shade[strap & (((XX - 6) % 13) == 6) & ((YY == 16) | (YY == 46))] = 0.85
    ring = np.abs(np.hypot(XX + 0.5 - 32, YY + 0.5 - 32) - 4) < 1.0
    c.paint(ring, "iron_black")
    c.shade[ring] = 0.65
    c.shade[a & ~box(7, 7, 57, 57)] = 0.2
    return finish(c, a, 400203)


@prop("exit_arrow_floor", "Exit arrow (floor)", "Floor details", "floor", 1,
      "exit arrow floor marking green glow escape route emergency photoluminescent", "urban industrial scifi military horror")
def exit_arrow_floor():
    c = T.Canvas("glow_paint")
    shaft = box(27, 22, 37, 44)
    head = (np.abs(XX + 0.5 - 32) < (YY - 3) * 0.75) & (YY >= 4) & (YY < 22)
    a = worn(shaft | head, 400301, 0.86)
    c.shade = 0.6 + (T.fbm(8, 2, 400302) - 0.5) * 0.15
    letters = word("EXIT", 11, 49, 2)
    a = a | letters
    c.paint(letters, "glow_paint")
    c.shade[letters] = 0.85
    return finish(c, a, 400303)


def roundel(c, seed, symbol):
    """A worn yellow disc with a black symbol and rim (alpha mask returned)."""
    d = np.hypot(XX + 0.5 - 32, YY + 0.5 - 32)
    disk_m = d < 27
    rim = (d >= 24) & (d < 27)
    c.paint(disk_m, "hz_yellow")
    c.shade = 0.62 + (T.fbm(8, 2, seed) - 0.5) * 0.12
    blk = (symbol | rim) & disk_m
    c.paint(blk, "hz_black")
    c.shade[blk] = 0.35
    return worn(disk_m, seed + 1, 0.9)


@prop("biohazard_floor", "Biohazard symbol (floor)", "Floor details", "floor", 1,
      "biohazard symbol floor marking quarantine lab containment warning painted yellow", "scifi horror industrial military")
def biohazard_floor():
    c = T.Canvas("hz_yellow")
    d = np.hypot(XX + 0.5 - 32, YY + 0.5 - 32)
    sym = np.zeros((S, S), bool)
    for k in range(3):
        an = -math.pi / 2 + k * 2 * math.pi / 3
        outer = disk(32 + math.cos(an) * 8.5, 32 + math.sin(an) * 8.5, 8.5)
        inner = disk(32 + math.cos(an) * 11, 32 + math.sin(an) * 11, 5.5)
        sym |= outer & ~inner
    sym |= np.abs(d - 8.5) < 1.6
    sym &= ~(d < 3.0)
    a = roundel(c, 400401, sym)
    return finish(c, a, 400402)


@prop("radiation_floor", "Radiation symbol (floor)", "Floor details", "floor", 1,
      "radiation trefoil symbol floor marking nuclear reactor warning painted yellow", "scifi industrial military postapoc")
def radiation_floor():
    c = T.Canvas("hz_yellow")
    d = np.hypot(XX + 0.5 - 32, YY + 0.5 - 32)
    ang = np.arctan2(YY + 0.5 - 32, XX + 0.5 - 32)
    blade = ((np.degrees(ang) + 90) % 120) < 60
    sym = (blade & (d > 6) & (d < 20)) | (d < 4)
    a = roundel(c, 400501, sym)
    return finish(c, a, 400502)


@prop("medical_cross_floor", "Medical cross (floor)", "Floor details", "floor", 0.8,
      "medical cross red floor marking hospital first aid clinic helipad painted", "urban military horror")
def medical_cross_floor():
    c = T.Canvas("paint_white")
    d = np.hypot(XX + 0.5 - 32, YY + 0.5 - 32)
    a = worn(d < 28, 400601, 0.9)
    c.shade = 0.62 + (T.fbm(8, 2, 400602) - 0.5) * 0.1
    cross = box(25, 10, 39, 54) | box(10, 25, 54, 39)
    c.paint(cross, "fresco_red")
    c.shade[cross] = 0.5
    return finish(c, a, 400603)


@prop("red_line_floor", "Red warning line (floor)", "Floor details", "floor", 1,
      "red line warning stop floor marking painted do not cross boundary", "industrial military scifi urban")
def red_line_floor():
    c = T.Canvas("fresco_red")
    band = box(0, 26, 64, 38)
    a = worn(band, 400701, 0.86)
    c.shade = 0.5 + (T.fbm(8, 2, 400702) - 0.5) * 0.12
    return finish(c, a, 400703)


@prop("restricted_floor", "Restricted area border (floor)", "Floor details", "floor", 1,
      "restricted area marking red white hatched border floor keep out zone warehouse", "industrial military scifi urban")
def restricted_floor():
    c = T.Canvas("paint_white")
    band = box(2, 2, 62, 62) & ~box(10, 10, 54, 54)
    red = band & (((XX + YY) % 10) < 5)
    c.shade = 0.62 + (T.fbm(8, 2, 400801) - 0.5) * 0.1
    c.paint(red, "fresco_red")
    c.shade[red] = 0.5
    a = worn(band, 400802, 0.86)
    return finish(c, a, 400803)


@prop("landing_pad", "Landing pad marker", "Floor details", "floor", 3,
      "landing pad helipad h marker circle helicopter roof floor marking", "military urban scifi", tiles=1)
def landing_pad():
    c = T.Canvas("hz_yellow")
    d = np.hypot(XX + 0.5 - 32, YY + 0.5 - 32)
    ring = (d > 24) & (d < 29)
    h = box(22, 18, 27, 46) | box(37, 18, 42, 46) | box(22, 30, 42, 34)
    c.shade = 0.62 + (T.fbm(8, 2, 400901) - 0.5) * 0.1
    c.paint(h, "paint_white")
    c.shade[h] = 0.65
    a = worn(ring | h, 400902, 0.9)
    return finish(c, a, 400903)


@prop("star_stencil_floor", "Military star stencil (floor)", "Floor details", "floor", 1,
      "military star stencil white floor marking army insignia hangar vehicle bay", "military")
def star_stencil_floor():
    c = T.Canvas("paint_white")
    d = np.hypot(XX + 0.5 - 32, YY + 0.5 - 32)
    ring = (d > 25) & (d < 28)
    star = T.Pen().poly(T.star_pts(32, 33, 22)).mask()
    c.shade = 0.62 + (T.fbm(8, 2, 401001) - 0.5) * 0.1
    a = worn(ring | star, 401002, 0.84)
    return finish(c, a, 401003)


@prop("missing_tiles", "Missing tiles (floor)", "Floor details", "floor", 1,
      "missing tiles broken floor damage adhesive screed gap shards abandoned", "urban horror postapoc")
def missing_tiles():
    r = T.rng(401100)
    c = T.Canvas("adhesive")
    a = box(16, 16, 32, 48) | box(32, 32, 48, 48)
    c.shade = 0.45 + (((XX + YY) % 3) == 0) * 0.12 + (T.white(401102) - 0.5) * 0.1
    c.shade += T.emboss(~a, 0, 0, cast=0.3) * a
    shards = np.zeros((S, S), bool)
    for _ in range(5):
        shards |= disk(r.uniform(18, 46), r.uniform(18, 46), r.uniform(1.0, 2.2))
    shards &= a
    c.paint(shards, "tile_white")
    c.shade[shards] = 0.65
    return finish(c, a, 401103)


@prop("cables_floor", "Cables across the floor", "Floor details", "floor", 1,
      "cables wires floor exposed power leads tangled industrial server stage", "industrial scifi urban military horror")
def cables_floor():
    c = T.Canvas("cable")
    a = np.zeros((S, S), bool)
    for k, (y0, name) in enumerate(((22, "cable"), (30, "cable_red"), (38, "cable"), (44, "cable_yel"))):
        yy = y0 + np.sin(XX / (7.0 + k) + k * 1.3) * 4
        m = np.abs(YY + 0.5 - yy) < 1.3
        c.paint(m, name)
        c.shade[m] = (0.35 + np.clip(1.3 - np.abs(YY + 0.5 - yy), 0, 1) * 0.35)[m]
        a |= m
    return finish(c, a, 401201)


@prop("roots_floor", "Creeping roots (floor)", "Floor details", "floor", 1,
      "roots creeping floor overgrown tree ruins jungle cave organic vines", "nature fantasy ancient horror prehistoric")
def roots_floor():
    r = T.rng(401300)
    c = T.Canvas("root")
    pen = T.Pen()
    for _ in range(5):
        x, y = r.uniform(10, 54), r.uniform(10, 54)
        pts = [(x, y)]
        an = r.uniform(0, 2 * math.pi)
        for _ in range(7):
            an += r.normal(0, 0.45)
            x, y = x + math.cos(an) * 4, y + math.sin(an) * 4
            pts.append((min(max(x, 2), 61), min(max(y, 2), 61)))
        pen.line(pts, width=int(r.integers(1, 4)))
    a = pen.mask()
    c.shade = 0.5 + (T.fbm(8, 2, 401301) - 0.5) * 0.2
    c.shade[a & ~T.shift(a, -1, 0)] += 0.15
    c.shade[a & ~T.shift(a, 1, 0)] -= 0.15
    return finish(c, a, 401302)


# ------------------------------------------------------------------ ceiling details

@prop("sprinkler", "Fire sprinkler", "Ceiling details", "ceiling", 0.3,
      "sprinkler fire suppression ceiling head pipe brass office warehouse", "urban industrial scifi military")
def sprinkler():
    c = T.Canvas("brass")
    a = box(29, 0, 35, 30) | box(22, 30, 42, 34) | box(30, 34, 34, 42)
    c.shade = np.where((XX % 2) == 0, 0.6, 0.45).astype(float)
    c.shade[box(22, 30, 42, 34)] = 0.7
    bulb = box(31, 36, 33, 40)
    c.paint(bulb, "fresco_red")
    c.shade[bulb] = 0.6
    return finish(c, a, 401401)


@prop("smoke_detector", "Smoke detector", "Ceiling details", "ceiling", 0.35,
      "smoke detector alarm ceiling white disc red led fire safety", "urban industrial scifi horror")
def smoke_detector():
    c = T.Canvas("smoke_white")
    a = box(12, 0, 52, 14) & (np.abs(XX + 0.5 - 32) < 20 - np.clip(YY - 8, 0, 6) * 1.5)
    c.shade = 0.62 - (YY / 14) * 0.25
    c.shade[a & ((YY == 6) | (YY == 9))] -= 0.12
    led = box(40, 10, 42, 12)
    c.paint(led, "fresco_red")
    c.shade[led] = 0.9
    return finish(c, a, 401501)


@prop("dome_camera", "Ceiling security camera", "Ceiling details", "ceiling", 0.5,
      "security camera ceiling cctv drop arm surveillance lens red light", "urban industrial scifi military horror")
def dome_camera():
    c = T.Canvas("smoke_white")
    arm = box(30, 0, 34, 22)
    body = (np.abs(YY + 0.5 - 28) < 6) & (XX >= 16) & (XX < 46)
    hood = (np.abs(YY + 0.5 - 22) < 1.5) & (XX >= 14) & (XX < 48)
    lens = disk(17, 28, 4)
    a = arm | body | hood | lens
    c.shade = 0.55 + T.cyl((YY + 0.5 - 28) / 6.0) * 0.2
    c.paint(arm, "steel")
    c.shade[arm] = T.cyl((XX + 0.5 - 32) / 2.0)[arm]
    c.paint(lens, "void_dark")
    c.shade[lens] = 0.15
    c.shade[disk(16, 27, 1.2)] = 0.7
    led = box(40, 24, 42, 26)
    c.paint(led, "fresco_red")
    c.shade[led] = 0.9
    return finish(c, a, 401601)


@prop("pa_speaker", "PA horn speaker", "Ceiling details", "ceiling", 0.5,
      "speaker horn pa public address loudspeaker ceiling intercom alarm tannoy", "urban industrial military scifi horror")
def pa_speaker():
    c = T.Canvas("galv_dull")
    rod = box(36, 0, 39, 16)
    horn = (XX >= 14) & (XX < 44) & (np.abs(YY + 0.5 - 20) < 2.5 + (44 - XX) * 0.3)
    a = rod | horn
    c.shade = 0.4 + T.cyl((YY + 0.5 - 20) / 11.0) * 0.4
    mouth = horn & (XX < 16)
    c.paint(mouth, "void_dark")
    c.shade[mouth] = 0.15
    return finish(c, a, 401701)


@prop("hanging_wires", "Hanging wires", "Ceiling details", "ceiling", 1,
      "wires hanging cables dangling loose exposed wiring ceiling broken electrical", "horror industrial postapoc scifi urban")
def hanging_wires():
    r = T.rng(401800)
    c = T.Canvas("cable")
    a = np.zeros((S, S), bool)
    for k, name in enumerate(("cable", "cable_red", "cable", "cable_yel", "cable")):
        x0, L = 14 + k * 9 + r.uniform(-2, 2), int(r.integers(26, 58))
        for y in range(L):
            x = int(round(x0 + math.sin(y / 9.0 + k) * 2 * y / L))
            a[y, x % S] = True
            c.mat[y, x % S] = T.mat(c, name)
            c.shade[y, x % S] = 0.45
        end = box(int(x0) - 1, L, int(x0) + 2, L + 2)
        c.paint(end, "brass")
        c.shade[end] = 0.8
        a |= end
    return finish(c, a, 401801)


@prop("hanging_chains", "Hanging chains", "Ceiling details", "ceiling", 1,
      "chains hanging ceiling iron links dungeon torture industrial horror", "horror medieval industrial fantasy")
def hanging_chains():
    c = T.Canvas("iron_black")
    a = np.zeros((S, S), bool)
    for x0, L in ((22, 54), (40, 40)):
        for y in range(0, L, 4):
            link = (np.abs(np.hypot((XX + 0.5 - x0) * (1.6 if (y // 4) % 2 else 0.8), YY + 0.5 - y - 2) - 2.2) < 0.8)
            a |= link & (YY < L)
    c.shade = 0.55 + T.cyl((XX % 4 - 1.5) / 2.0) * 0.1
    c.shade[a & ~T.shift(a, 1, 0)] += 0.2
    return finish(c, a, 401901)


@prop("cobweb_hanging", "Hanging cobwebs", "Ceiling details", "ceiling", 1,
      "cobwebs spider webs hanging ceiling dusty strands abandoned haunted", "horror medieval fantasy")
def cobweb_hanging():
    r = T.rng(402000)
    c = T.Canvas("ash")
    a = np.zeros((S, S), bool)
    for _ in range(9):
        x0 = r.uniform(4, 60)
        L = r.uniform(10, 40)
        sag = r.uniform(-6, 6)
        for t in np.linspace(0, 1, 60):
            x, y = x0 + sag * math.sin(t * math.pi), t * L
            a[int(y) % S, int(x) % S] = True
    for k in range(4):
        y = 4 + k * 5
        for x in range(4, 60):
            if T.white(402001 + k)[0, x] < 0.7:
                a[int(y + math.sin(x / 6.0) * 2) % S, x] = True
    c.shade = 0.65 + (T.white(402005) - 0.5) * 0.2
    return finish(c, a, 402006)


@prop("exit_sign_hanging", "Hanging exit sign", "Ceiling details", "ceiling", 0.8,
      "exit sign hanging ceiling green lit emergency escape box", "urban industrial scifi military horror",
      light={"color": "#7dff9a", "radius": 2, "flicker": False})
def exit_sign_hanging():
    c = T.Canvas("steel")
    rods = box(18, 0, 20, 20) | box(44, 0, 46, 20)
    sign = box(10, 20, 54, 40)
    a = rods | sign
    c.shade = np.full((S, S), 0.5)
    c.paint(sign, "exit_green")
    c.shade[sign] = 0.55
    c.shade[sign & ~box(11, 21, 53, 39)] = 0.3
    txt = word("EXIT", 21, 28, 1)
    c.paint(txt, "paint_white")
    c.shade[txt] = 0.9
    return finish(c, a, 402101)


@prop("hanging_debris", "Hanging ceiling debris", "Ceiling details", "ceiling", 1,
      "debris hanging ceiling broken tile insulation dangling collapsed damaged", "horror postapoc urban industrial")
def hanging_debris():
    r = T.rng(402200)
    c = T.Canvas("ceil_tile")
    tile = T.Pen().poly([(14, 0), (40, 0), (36, 18), (18, 26)]).mask()
    insul = T.Pen().poly([(42, 0), (56, 0), (52, 30), (46, 36), (44, 20)]).mask()
    wire = box(24, 26, 25, 44)
    a = tile | insul | wire
    c.shade = 0.55 + (T.white(402201) - 0.5) * 0.12
    c.shade[tile & ~T.shift(tile, -1, 0)] -= 0.15
    c.paint(insul, "pink_insul" if "pink_insul" in T.PAL else "insul")
    c.shade[insul] = (0.5 + (T.fbm(16, 2, 402202) - 0.5) * 0.3)[insul]
    c.paint(wire, "cable")
    c.shade[wire] = 0.4
    _ = r
    return finish(c, a, 402203)


@prop("ceiling_fan", "Ceiling fan", "Ceiling details", "ceiling", 1,
      "ceiling fan blades motor rod tropical office bar slow spinning", "urban horror hunting")
def ceiling_fan():
    c = T.Canvas("oak_dark")
    rod = box(31, 0, 33, 14)
    motor = box(26, 14, 38, 20)
    blades = (np.abs(YY + 0.5 - 21) < 1.5) & (XX >= 4) & (XX < 60)
    a = rod | motor | blades
    c.shade = 0.5 + (T.fbm(8, 2, 402301) - 0.5) * 0.1
    c.paint(rod | motor, "brass")
    c.shade[rod | motor] = (0.45 + T.cyl((XX + 0.5 - 32) / 6.0) * 0.3)[rod | motor]
    c.shade[blades & (YY == 20)] += 0.15
    return finish(c, a, 402302)


@prop("track_spotlights", "Track spotlights", "Ceiling details", "ceiling", 0.8,
      "spotlights track lighting ceiling rail gallery shop spot lamps", "urban scifi",
      light={"color": "#fff0c8", "radius": 3, "flicker": False})
def track_spotlights():
    c = T.Canvas("acoustic_bk" if "acoustic_bk" in T.PAL else "iron_black")
    rail = box(4, 0, 60, 4)
    a = rail.copy()
    for x0 in (14, 32, 50):
        stem = box(x0 - 1, 4, x0 + 1, 9)
        can = (YY >= 9) & (YY < 21) & (np.abs(XX + 0.5 - x0 - (YY - 9) * 0.25) < 4)
        lens = can & (YY >= 19)
        a |= stem | can
        c.shade[can] = T.cyl((XX + 0.5 - x0) / 4.0)[can] * 0.6 + 0.1
        c.paint(lens, "glow_white")
        c.shade[lens] = 0.9
    c.shade[rail] = 0.5
    return finish(c, a, 402401)


@prop("beacon_ceiling", "Red warning beacon (ceiling)", "Ceiling details", "ceiling", 0.4,
      "warning beacon red light rotating alarm ceiling emergency lockdown siren", "industrial military scifi horror",
      light={"color": "#ff4030", "radius": 3, "flicker": True})
def beacon_ceiling():
    c = T.Canvas("steel")
    base = box(22, 0, 42, 6)
    dome = (YY >= 6) & (np.hypot((XX + 0.5 - 32) / 10.0, (YY + 0.5 - 6) / 14.0) < 1)
    cage = dome & (((XX % 5) == 0) | (YY == 13))
    a = base | dome
    c.shade[base] = 0.45
    c.paint(dome, "led_red")
    c.shade[dome] = (0.9 - np.hypot(XX + 0.5 - 28, YY + 0.5 - 10) * 0.04)[dome]
    c.paint(cage, "steel")
    c.shade[cage] = 0.4
    return finish(c, a, 402501)


@prop("hanging_roots", "Hanging roots", "Ceiling details", "ceiling", 1,
      "roots hanging ceiling cave tunnel burrow earth dangling organic", "nature horror fantasy prehistoric ancient")
def hanging_roots():
    r = T.rng(402600)
    c = T.Canvas("root")
    pen = T.Pen()
    for _ in range(7):
        x, y = r.uniform(6, 58), 0.0
        pts = [(x, y)]
        L = r.uniform(20, 56)
        while y < L:
            y += 4
            x += r.normal(0, 1.5)
            pts.append((min(max(x, 1), 62), y))
        pen.line(pts, width=int(r.integers(1, 3)))
    a = pen.mask() & (YY < 62)
    c.shade = 0.5 + (T.fbm(8, 2, 402601) - 0.5) * 0.25
    c.shade[a & ~T.shift(a, 0, 1)] += 0.12
    return finish(c, a, 402602)



# ------------------------------------------------------------------ flat on the ceiling
# Mount "ceiling_flat": drawn face down on the ceiling, so these are marks seen from below.

def spot(cx, cy, r, seed, rough=0.45, cells=6):
    """A rounded, ragged patch around (cx, cy) that stays inside the picture; returns (mask, d) with d < 1 inside."""
    d = np.hypot(XX + 0.5 - cx, YY + 0.5 - cy) / r + (T.fbm(cells, 3, seed) - 0.5) * rough
    return (d < 1) & box(1, 1, 63, 63), d


@prop("water_stain_ceiling", "Water stain (ceiling)", "Ceiling details", "ceiling_flat", 1.5,
      "water stain ceiling leak damp tide ring brown flat mark abandoned", "urban horror postapoc survival")
def water_stain_ceiling():
    c = T.Canvas("ceil_stain")
    a, d = spot(32, 32, 27, 403001, rough=0.6, cells=4)
    c.shade = 0.5 - (1 - np.clip(d, 0, 1)) * 0.08 + (T.fbm(8, 2, 403002) - 0.5) * 0.06
    # tide lines where the water stopped, each time a little further out
    lines = a & ~T.erode(a)
    for ring in (0.45, 0.72, 0.93):
        lines |= a & (np.abs(d - ring) < 0.04)
    c.shade[lines] -= 0.2
    # between the lines only a thin wash: every other pixel, so the ceiling shows through
    a = lines | (a & (T.BAYER + (1 - np.clip(d, 0, 1)) * 0.25 > 0.55))
    return finish(c, a, 403003, dither=0.25, grain=0.1)


@prop("crack_ceiling", "Ceiling cracks", "Ceiling details", "ceiling_flat", 2,
      "crack cracks ceiling plaster concrete split fracture damage flat mark", "urban horror postapoc military survival")
def crack_ceiling():
    r = T.rng(403100)
    c = T.Canvas("concrete")
    m = np.zeros((S, S), bool)
    for k in range(5):
        T.crack(r, 32, 32, int(r.integers(22, 29)), k * 2 * math.pi / 5 + r.uniform(-0.3, 0.3), wiggle=0.25, _m=m)
    m &= np.hypot(XX + 0.5 - 32, YY + 0.5 - 32) < 29  # drops any part that wrapped round
    chips = np.zeros((S, S), bool)
    for _ in range(5):
        x, y = r.uniform(24, 40, 2)
        chips |= spot(x, y, r.uniform(1.5, 3.2), int(r.integers(1, 9999)), rough=0.5)[0]
    lip = T.shift(m, 1, 0) & ~m
    a = m | lip | chips
    c.shade = np.where(m, 0.1, 0.5)
    c.shade[lip] = 0.62
    c.shade[chips & ~m] = (0.36 + (T.white(403101) - 0.5) * 0.1)[chips & ~m]
    return finish(c, a, 403102, dither=0.15, grain=0.1)


@prop("scorch_ceiling", "Scorch mark (ceiling)", "Ceiling details", "ceiling_flat", 2,
      "scorch soot burn smoke fire blast black ceiling flat mark explosion", "horror postapoc military urban survival")
def scorch_ceiling():
    c = T.Canvas("soot")
    _, d = spot(32, 32, 29, 403201, rough=0.7, cells=5)
    # smoke thins out towards the edge: a dithered edge, as the picture is either on or off
    a = (d + (T.BAYER - 0.5) * 0.35 < 0.95) & box(1, 1, 63, 63)
    c.shade = 0.2 + np.clip(d, 0, 1) * 0.5 + (T.fbm(8, 2, 403202) - 0.5) * 0.12
    return finish(c, a, 403203, dither=0.2, grain=0.15)


@prop("mold_ceiling", "Mould patch (ceiling)", "Ceiling details", "ceiling_flat", 1.5,
      "mold mould mildew damp black green ceiling spots flat mark abandoned rot", "horror urban postapoc survival")
def mold_ceiling():
    c = T.Canvas("mold_black")
    _, d = spot(32, 32, 28, 403301, rough=0.7, cells=4)
    dense = np.clip(1 - d, 0, 1)
    colonies = (T.fbm(12, 2, 403302) > 0.42) & (T.white(403303) < 0.25 + dense * 0.9)
    a = colonies & (d < 1) & box(1, 1, 63, 63)
    a = a | (T.erode(T.dilate(a)) & (d < 0.6))
    c.shade = 0.3 + (T.white(403304) - 0.5) * 0.3 + (1 - dense) * 0.15
    return finish(c, a, 403305, dither=0.2, grain=0.2)


@prop("blood_ceiling", "Blood splatter (ceiling)", "Ceiling details", "ceiling_flat", 1.5,
      "blood splatter spray ceiling gore horror flat mark arterial", "horror survival")
def blood_ceiling():
    r = T.rng(403400)
    c = T.Canvas("blood")
    c.shade = 0.5 + (T.fbm(8, 2, 403401) - 0.5) * 0.3
    a = T.blood_splat(c, r, 30, 34, 15, 403402, drips=0, toward=r.uniform(0, 2 * math.pi))
    a &= box(1, 1, 63, 63)
    c.paint(a, "blood")
    return finish(c, a, 403403, dither=0.2, grain=0.15)


@prop("inscription_ceiling", "Ancient inscription (ceiling)", "Ceiling details", "ceiling_flat", 2,
      "inscription ancient glyphs painted ochre ring sun ceiling temple tomb ritual flat mark", "ancient fantasy horror")
def inscription_ceiling():
    r = T.rng(403500)
    c = T.Canvas("fresco_ochre")
    pen = T.Pen()
    pen.ellipse(26, 26, 38, 38)
    ring = np.hypot(XX + 0.5 - 32, YY + 0.5 - 32)
    band = (np.abs(ring - 14.5) < 0.8) | (np.abs(ring - 27) < 0.8)
    for k in range(10):
        t = k * 2 * math.pi / 10
        T.glyph(pen, int(r.integers(0, 12)), 32 + math.cos(t) * 21 - 3, 32 + math.sin(t) * 21 - 3, 6)
    rays = np.zeros((S, S), bool)
    for k in range(8):
        t = k * math.pi / 4 + math.pi / 8
        for q in np.linspace(8, 12, 9):
            rays[int(32 + math.sin(t) * q), int(32 + math.cos(t) * q)] = True
    a = (pen.mask() | band | rays) & box(1, 1, 63, 63)
    # old paint, flaked away in places
    a &= ~((T.fbm(10, 2, 403501) > 0.62) & (T.white(403502) < 0.5))
    c.shade = 0.55 + (T.fbm(6, 2, 403503) - 0.5) * 0.25
    return finish(c, a, 403504, dither=0.2, grain=0.2)


def main():
    folder = OUT / PACK
    folder.mkdir(parents=True, exist_ok=True)
    data = {"pack": PACK, "props": {}}
    for p in PROPS:
        img = p["fn"]()
        assert img.shape == (S, S, 4), p["id"]
        Image.fromarray(img, "RGBA").save(folder / f"{p['id']}.png")
        data["props"][p["id"]] = {
            "name": p["name"], "group": p["group"], "tags": p["tags"], "packs": p["packs"],
            "file": f"{p['id']}.png", "views": 1, "tiles": p["tiles"], "mount": p["mount"], "size": p["size"],
            "solid": False, "light": p["light"], "notes": "",
        }
    (OUT / f"{PACK}.json").write_text(json.dumps(data, indent=1) + "\n", encoding="utf-8", newline="\n")
    print(f"wrote {len(PROPS)} props to {folder}")


if __name__ == "__main__":
    main()
