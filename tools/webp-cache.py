"""
Lossless WebP copies of the built-in PNG pictures, for the build (see tools/vite-webp.mjs).

    python tools/webp-cache.py <jobs.json>

jobs.json is a list of [png path, webp path]. Each picture is saved as WebP (lossless,
method 6, quality 80, "exact" so even the colour under see-through pixels is kept),
then read back: the WebP is kept only if it gives exactly the same RGBA pixels as the
PNG. Otherwise "<webp path>.keep" is written, and the build keeps that picture as PNG.

Every file is written under a temporary name and then renamed, so another build
running at the same time never reads half a file. The PNGs are only read.
"""

import json
import os
import sys
from concurrent.futures import ProcessPoolExecutor

from PIL import Image, features


def convert(job):
    src, out = job
    tmp = f"{out}.{os.getpid()}.tmp"
    try:
        with Image.open(src) as im:
            im.load()
            pixels = im.convert("RGBA")
        want = pixels.tobytes()
        pixels.save(tmp, "WEBP", lossless=True, quality=80, method=6, exact=True)
        with Image.open(tmp) as back:
            back.load()
            same = back.size == pixels.size and back.convert("RGBA").tobytes() == want
        if same:
            os.replace(tmp, out)
            return "webp"
        os.remove(tmp)
        reason = "the WebP gave different pixels"
    except Exception as e:  # a damaged or odd picture: the build keeps its PNG
        if os.path.exists(tmp):
            os.remove(tmp)
        reason = f"{type(e).__name__}: {e}"
    keep = f"{out}.keep"
    with open(f"{keep}.{os.getpid()}.tmp", "w", encoding="utf-8") as f:
        f.write(f"{src}\n{reason}\n")
    os.replace(f"{keep}.{os.getpid()}.tmp", keep)
    return f"png ({os.path.basename(src)}: {reason})"


def main():
    if not features.check("webp"):
        print("webp-cache: this Pillow has no WebP support", file=sys.stderr)
        return 2
    with open(sys.argv[1], encoding="utf-8") as f:
        jobs = json.load(f)
    workers = int(os.environ.get("SFM_WEBP_WORKERS", "0")) or max(1, min(4, (os.cpu_count() or 2) - 1))
    done = 0
    kept_png = []
    with ProcessPoolExecutor(max_workers=workers) as pool:
        for result in pool.map(convert, jobs, chunksize=4):
            done += 1
            if result != "webp":
                kept_png.append(result)
            if done % 100 == 0 or done == len(jobs):
                print(f"webp-cache: {done} of {len(jobs)} pictures", flush=True)
    for k in kept_png[:20]:
        print(f"webp-cache: kept as {k}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
