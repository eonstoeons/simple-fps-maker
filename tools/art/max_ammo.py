"""
The "Max ammo box" pickup: an open olive supply crate with a little of every kind of
ammunition showing (rounds, shells, a rocket, a grenade, energy cells, arrows and bolts) and
a white band with a red "up to the top" chevron on its front. Made from Blender primitives with the helpers in
models.py; original, MIT, like everything in this folder (see ASSET_LICENSES.md).

  node tools/art/blender-queue.mjs tools/art/max_ammo.py -- tools/art/out/max_ammo
  python tools/art/max_ammo_sprite.py tools/art/out/max_ammo

Writes <out>/ammo_all.png (a large render) and <out>/max_ammo.json (its size).
"""
import json
import math
import os
import sys

os.environ['SFM_ART_LIB'] = '1'
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import models as M  # noqa: E402  (shapes, lights and camera; renders nothing on import)

R = math.radians
mat, box, cyl, ball, empty = M.mat, M.box, M.cyl, M.ball, M.empty


def build_max_ammo(root):
    olive = mat('maxammo_olive', (0.15, 0.17, 0.08), 0.1, 0.6)
    olive_dark = mat('maxammo_olive_dark', (0.09, 0.105, 0.05), 0.1, 0.65)
    white = mat('maxammo_white', (0.85, 0.85, 0.8), 0.0, 0.45)
    plus = mat('maxammo_plus', (0.85, 0.06, 0.04), 0.0, 0.4)
    W, D, H = 0.5, 0.3, 0.2
    t = 0.018
    # The crate: floor, four walls, corner posts, rope handles.
    box(root, (W, D, t), (0, 0, t / 2), m=olive, bev=0.004, name='floor')
    box(root, (W, t, H), (0, -D / 2 + t / 2, H / 2), m=olive, bev=0.004, name='front')
    box(root, (W, t, H), (0, D / 2 - t / 2, H / 2), m=olive, bev=0.004, name='back')
    for sx in (-1, 1):
        box(root, (t, D, H), (sx * (W / 2 - t / 2), 0, H / 2), m=olive, bev=0.004, name=f'side{sx}')
        for sy in (-1, 1):
            box(root, (0.03, 0.03, H + 0.01), (sx * (W / 2 - 0.012), sy * (D / 2 - 0.012), (H + 0.01) / 2), m=olive_dark, bev=0.005, name=f'post{sx}{sy}')
        cyl(root, 0.008, 0.1, (sx * (W / 2 + 0.008), 0, H * 0.7), m=M.STRAP(), seg=8, name=f'rope{sx}', axis='Y')
    # Rims along the top edge.
    box(root, (W + 0.01, 0.026, 0.02), (0, -D / 2 + 0.008, H - 0.006), m=olive_dark, bev=0.004, name='rim_front')
    # The lid, propped open behind.
    lid_len, lid_tilt = D * 0.95, 58  # thrown well back, so the contents show against it
    box(
        root,
        (W + 0.01, 0.02, lid_len),
        (0, D / 2 + math.sin(R(lid_tilt)) * lid_len / 2, H + math.cos(R(lid_tilt)) * lid_len / 2),
        rot=(-lid_tilt, 0, 0),
        m=olive_dark,
        bev=0.005,
        name='lid',
    )
    # White band with a red chevron pointing up on the front: "everything, to the top".
    box(root, (W * 0.7, 0.004, 0.07), (0, -D / 2 - 0.001, H * 0.5), m=white, bev=0.002, name='band')
    for k, z in enumerate((H * 0.5 - 0.012, H * 0.5 + 0.012)):
        for sx in (-1, 1):
            box(root, (0.04, 0.006, 0.012), (sx * 0.014, -D / 2 - 0.003, z), rot=(0, sx * 35, 0), m=plus, bev=0.001, name=f'chevron{k}{sx}')
    for sx in (-1, 1):
        box(root, (0.07, 0.006, 0.012), (sx * 0.12, -D / 2 - 0.003, H * 0.5), m=M.YELLOW(), bev=0.001, name=f'stripe{sx}')

    # What sticks out of the top: a bit of every ammunition.
    top = H - 0.01
    # Rifle rounds standing in a row (front left).
    copper = mat('maxammo_copper', (0.55, 0.25, 0.1), 1.0, 0.35)
    for i in range(6):
        x = -0.2 + i * 0.022
        cyl(root, 0.009, 0.07, (x, -0.08, top + 0.01), m=M.BRASS(), seg=10, axis='Z', name=f'round{i}')
        cyl(root, 0.009, 0.022, (x, -0.08, top + 0.056), m=copper, r2=0.002, seg=10, axis='Z', name=f'tip{i}')
    # Red shotgun shells (front middle).
    hull = mat('maxammo_hull', (0.55, 0.05, 0.04), 0.0, 0.35)
    for i in range(4):
        x = -0.04 + i * 0.034
        cyl(root, 0.015, 0.06, (x, -0.075, top + 0.01), m=hull, seg=12, axis='Z', name=f'shell{i}')
        cyl(root, 0.0155, 0.016, (x, -0.075, top - 0.012), m=M.BRASS(), seg=12, axis='Z', name=f'shellbase{i}')
    # Glowing energy cells (front right).
    glow = mat('maxammo_cell', (0.25, 0.9, 1.0), 0.0, 0.2, emit=(0.2, 0.85, 1.0), strength=3.0)
    band = mat('maxammo_cellband', (0.03, 0.06, 0.08), 0.5, 0.4)
    for i, x in enumerate((0.12, 0.17)):
        cyl(root, 0.022, 0.09, (x, -0.07, top + 0.02), m=glow, seg=16, axis='Z', name=f'cell{i}')
        cyl(root, 0.0235, 0.01, (x, -0.07, top + 0.05), m=band, seg=16, axis='Z', name=f'cellband{i}')
    # A rocket lying across the back, warhead out to the right.
    cyl(root, 0.03, 0.28, (0.03, 0.06, top + 0.035), m=M.OLIVE(), seg=16, axis='X', name='rocket')
    cyl(root, 0.03, 0.09, (0.215, 0.06, top + 0.035), m=M.RED(), r2=0.004, seg=16, axis='X', name='warhead')
    # A grenade (back left).
    gren = mat('maxammo_grenade', (0.2, 0.22, 0.12), 0.2, 0.5)
    ball(root, 0.035, (-0.185, 0.02, top + 0.03), scale=(1, 1, 1.2), m=gren, name='grenade')
    box(root, (0.014, 0.014, 0.02), (-0.185, 0.02, top + 0.08), m=M.GUNMETAL(), bev=0.003, name='grenade_cap')
    # Arrows and bolts leaning up out of the back right corner.
    shaft = mat('maxammo_shaft', (0.45, 0.3, 0.15), 0.0, 0.6)
    fletch = mat('maxammo_fletch', (0.7, 0.12, 0.08), 0.0, 0.7)
    for i, (x, lean) in enumerate(((0.13, 12), (0.155, 18), (0.18, 8))):
        a = empty(f'arrow{i}', root, (x, 0.1, top), (lean, -8, 0))
        cyl(a, 0.005, 0.26, (0, 0, 0.1), m=shaft, seg=6, axis='Z', name=f'arrow_shaft{i}')
        box(a, (0.003, 0.03, 0.05), (0, 0, 0.2), m=fletch, bev=0.0, name=f'arrow_fletch{i}')
    for i, x in enumerate((-0.07, -0.05)):
        b = empty(f'bolt{i}', root, (x, 0.1, top), (14, 6, 0))
        cyl(b, 0.006, 0.16, (0, 0, 0.05), m=M.GUNMETAL(), seg=6, axis='Z', name=f'bolt_shaft{i}')
        box(b, (0.003, 0.024, 0.03), (0, 0, 0.11), m=M.YELLOW(), bev=0.0, name=f'bolt_fletch{i}')


def main():
    os.makedirs(M.OUT, exist_ok=True)
    meta = {}
    M.shoot_pickup('ammo_all', meta, build_max_ammo, (0, 0, 0), (0, 0, -16), 22)
    with open(os.path.join(M.OUT, 'max_ammo.json'), 'w') as fh:
        json.dump(meta, fh, indent=1)


main()
