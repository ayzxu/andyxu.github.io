#!/usr/bin/env python3
"""fetch-ustopo: a location's ground from the air, out of USGS's own maps.

Every US Topo sheet is a PDF with the year's NAIP aerial photograph under the
map, as a layer of its own at about 1.5 m a pixel, and the sheets sit in an
open S3 bucket. So where the imagery service (fetch-world.mjs,
fetch-aerial.mjs) can't be reached, the same photographs can be had here, a
little softer:

    pip install pikepdf pillow numpy pyproj
    python3 -I tools/world/fetch-ustopo.py <id>

The location names its sheets (`ustopo`: ["CA/CA_San_Francisco_North_20211230", …],
the first one winning where two overlap). Writes what those two scripts do:

    cache/<id>/imagery/<I>_<J>.png   blocks of 8 x 8 chunks at 4 m a pixel
    cache/<id>/aerial/<I>_<J>.jpg    tiles of 2 x 2 chunks at 1 m a pixel

(The photographs are USDA NAIP's, public domain.)"""

import io
import json
import math
import re
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import pikepdf
from PIL import Image
from pyproj import Transformer

Image.MAX_IMAGE_PIXELS = None
HERE = Path(__file__).resolve().parent
BUCKET = "https://prd-tnm.s3.amazonaws.com/StagedProducts/Maps/USTopo/PDF/"
CHUNK, BLOCK, BLOCK_PX, TILE = 256, 8, 512, 512


def sheet(path):
    """A sheet's photograph as one array, and the way from a place (UTM) to its pixel"""
    pdf = pikepdf.open(path)
    page = pdf.pages[0]
    images = {k: v for k, v in page.Resources.XObject.items() if v.get("/Subtype") == "/Image"}
    # where each strip of the photograph is put on the page
    ctm, stack, at = np.eye(3), [], {}
    for ops, op in pikepdf.parse_content_stream(page):
        o = str(op)
        if o == "q":
            stack.append(ctm)
        elif o == "Q":
            ctm = stack.pop() if stack else np.eye(3)
        elif o == "cm":
            a, b, c, d, e, f = map(float, ops)
            ctm = np.array([[a, b, 0], [c, d, 0], [e, f, 1]]) @ ctm
        elif o == "Do" and str(ops[0]) in images:
            at.setdefault(str(ops[0]), ctm.copy())
    # (the photograph is the full-width strips one under another; anything else is the map's own furniture)
    wide = max((int(images[k].Width) for k in at if int(images[k].Height) < 400), default=0)
    strips = sorted(((m[2, 1] + max(0, m[1, 1]), k, m) for k, m in at.items() if int(images[k].Width) == wide and int(images[k].Height) < 400), key=lambda s: -s[0])
    left = strips[0][2][2, 0]
    top = strips[0][0]
    scale = abs(strips[0][2][0, 0]) / wide  # points a pixel
    bottom = min(m[2, 1] + min(0, m[1, 1]) for _, _, m in strips)
    out = np.zeros((round((top - bottom) / scale), wide, 3), np.uint8)
    for y, k, m in strips:
        im = np.asarray(pikepdf.PdfImage(images[k]).as_pil_image().convert("RGB"))
        if m[1, 1] < 0:
            im = im[::-1]
        r = round((top - y) / scale)
        n = min(len(im), len(out) - r)
        out[r : r + n] = im[:n]
    # the map's viewport: page points against degrees at its corners, straight lines in UTM
    vp = max((v for v in page.VP if "/GPTS" in v.get("/Measure", {})), key=lambda v: abs(float(v.BBox[2] - v.BBox[0]) * float(v.BBox[3] - v.BBox[1])))
    zone = int(re.search(r"Zone[ _](\d+)N", str(vp.Measure.GCS.WKT)).group(1))
    utm = Transformer.from_crs("EPSG:4269", f"EPSG:269{zone:02d}", always_xy=True)
    x0, y0, x1, y1 = map(float, vp.BBox)
    gpts = [float(v) for v in vp.Measure.GPTS]
    lpts = [float(v) for v in vp.Measure.LPTS]
    lo, hi = [], []
    for i in range(0, len(gpts), 2):
        lo.append(utm.transform(gpts[i + 1], gpts[i]))
        hi.append((x0 + (x1 - x0) * lpts[i], y0 + (y1 - y0) * lpts[i + 1]))
    A = np.array([[e, n, 1] for e, n in lo])
    e0 = A[:, :2].mean(0)
    A[:, :2] -= e0
    fit = np.linalg.lstsq(A, np.array(hi), rcond=None)[0]
    miss = np.abs(A @ fit - np.array(hi)).max()

    def pixel(e, n):
        p = np.stack([e - e0[0], n - e0[1], np.ones_like(e)], -1) @ fit
        return (p[..., 0] - left) / scale, (top - p[..., 1]) / scale

    metres = 1 / (np.hypot(*fit[0]) / scale)
    print(f"  {path.name}: {out.shape[1]} x {out.shape[0]} px, {metres:.2f} m a pixel, corners within {miss:.3f} pt")
    return out, pixel, utm


def main():
    ident = sys.argv[1]
    loc = json.loads((HERE / "locations" / f"{ident}.json").read_text())
    cache = HERE / "cache" / ident
    raw = cache / "ustopo"
    raw.mkdir(parents=True, exist_ok=True)
    t0 = time.time()

    def get(name):
        f = raw / f"{Path(name).name}.pdf"
        if not f.exists():
            req = urllib.request.Request(f"{BUCKET}{name}_TM_geo.pdf", headers={"User-Agent": "world-builder/1.0"})
            f.write_bytes(urllib.request.urlopen(req, timeout=300).read())
        return f

    with ThreadPoolExecutor(4) as ex:
        sheets = list(ex.map(lambda n: sheet(get(n)), loc["ustopo"]))
    o, b = loc["origin"], loc["bbox"]
    m_lat = 110540
    m_lon = 111320 * math.cos(math.radians(o["lat"]))

    def picture(x0, z0, side, px):
        """The ground in a square of the world's frame, `px` pixels a side"""
        # (from a few samples a pixel, so a coarse picture isn't a speckle of single pixels)
        k = max(1, round(side / px / 1.5))
        g = (np.arange(px * k) + 0.5) * side / (px * k)
        x, z = np.meshgrid(x0 + g, z0 + g)
        lon, lat = o["lon"] + x / m_lon, o["lat"] - z / m_lat
        out = np.zeros((px * k, px * k, 3), np.float32)
        have = np.zeros((px * k, px * k), bool)
        for im, pixel, utm in sheets:
            if have.all():
                break
            # (a square of the frame is all but straight in UTM: its corners do)
            ce, cn = utm.transform(lon[[0, 0, -1, -1], [0, -1, 0, -1]], lat[[0, 0, -1, -1], [0, -1, 0, -1]])
            u = np.linspace(0, 1, px * k)
            U, V = np.meshgrid(u, u)
            e = (ce[0] * (1 - U) + ce[1] * U) * (1 - V) + (ce[2] * (1 - U) + ce[3] * U) * V
            n = (cn[0] * (1 - U) + cn[1] * U) * (1 - V) + (cn[2] * (1 - U) + cn[3] * U) * V
            c, r = pixel(e, n)
            c, r = c - 0.5, r - 0.5
            c0, r0 = np.floor(c).astype(int), np.floor(r).astype(int)
            ok = (c0 >= 0) & (r0 >= 0) & (c0 + 1 < im.shape[1]) & (r0 + 1 < im.shape[0]) & ~have
            if not ok.any():
                continue
            c0, r0, fc, fr = c0[ok], r0[ok], (c[ok] - c0[ok])[:, None], (r[ok] - r0[ok])[:, None]
            p = im[r0, c0] * (1 - fc) * (1 - fr) + im[r0, c0 + 1] * fc * (1 - fr) + im[r0 + 1, c0] * (1 - fc) * fr + im[r0 + 1, c0 + 1] * fc * fr
            # (white paper beyond the sheet's own edge, black beyond the photograph's)
            s = p.sum(1)
            real = (s > 20) & (s < 762)
            idx = np.argwhere(ok)[real]
            out[idx[:, 0], idx[:, 1]] = p[real]
            have[idx[:, 0], idx[:, 1]] = True
        if k > 1:
            w = have.reshape(px, k, px, k).sum((1, 3))
            out = out.reshape(px, k, px, k, 3).sum((1, 3)) / np.maximum(w, 1)[..., None]
            have = w > 0
        return out.clip(0, 255).astype(np.uint8), have.mean()

    w, s = (b["west"] - o["lon"]) * m_lon, -(b["south"] - o["lat"]) * m_lat
    e, n = (b["east"] - o["lon"]) * m_lon, -(b["north"] - o["lat"]) * m_lat
    jobs = []
    for name, per, px, kind in (("imagery", BLOCK, BLOCK_PX, "png"), ("aerial", 2, TILE, "jpg")):
        (cache / name).mkdir(exist_ok=True)
        side = per * CHUNK
        for I in range(math.floor(w / side), math.floor(e / side) + 1):
            for J in range(math.floor(n / side), math.floor(s / side) + 1):
                jobs.append((name, I, J, side, px, kind))

    def make(job):
        name, I, J, side, px, kind = job
        im, have = picture(I * side, J * side, side, px)
        if have == 0:
            return 0
        Image.fromarray(im).save(cache / name / f"{I}_{J}.{kind}", **({"quality": 80, "optimize": True} if kind == "jpg" else {}))
        return 1

    with ThreadPoolExecutor(4) as ex:
        made = sum(ex.map(make, jobs))
    print(f"{ident}: {made} pictures of {len(jobs)}, in {time.time() - t0:.0f}s")


if __name__ == "__main__":
    main()
