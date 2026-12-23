#!/usr/bin/env python3
"""fetch-lidar: a location's surface from the air, measured.

Reads the USGS 3D Elevation Program's public lidar (an Entwine Point Tile
set on S3, public domain) for a location that names one in its JSON:

    "lidar": { "ept": "CA_SanFrancisco_1_B23", "depth": 8 }

and writes rasters a metre a cell in the location's own frame (x east, z
south, metres from its origin) into cache/<id>/lidar/, for measure-lidar.py:

    top.npy       the highest thing in each cell (m above sea level), NaN where nothing was hit
    ground.npy    the lowest return classed as ground, NaN where there's none
    first.npy     first returns in the cell
    many.npy      returns from pulses that came back in pieces (leaves do that, roofs don't)
    grid.json     where the rasters lie

    pip install numpy laspy lazrs requests
    python3 tools/world/fetch-lidar.py <id>

`depth` is how far down the octree to read: 8 is about four points a square
metre, 7 about one. Nothing is kept of the points themselves."""

import io
import json
import math
import sys
import time
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from multiprocessing import get_context, shared_memory
from pathlib import Path

import laspy
import numpy as np
import requests

HERE = Path(__file__).resolve().parent
UA = {"User-Agent": "world-builder/1.0"}
ROOT = "https://usgs-lidar-public.s3.amazonaws.com"
R = 6378137.0
# noise, and what USGS withholds from the ground
SKIP = (7, 18)


def session():
    s = requests.Session()
    s.headers.update(UA)
    s.mount("https://", requests.adapters.HTTPAdapter(pool_maxsize=32, max_retries=requests.adapters.Retry(6, backoff_factor=0.5, status_forcelist=[429, 500, 502, 503, 504])))
    return s


def frame(origin):
    m_lat = 110_540
    m_lon = 111_320 * math.cos(math.radians(origin["lat"]))
    return m_lat, m_lon


def hierarchy(s, ept, depth, touches):
    """Every node down to `depth` that `touches` the region, and its points"""
    out = {}
    todo = ["0-0-0-0"]
    with ThreadPoolExecutor(16) as ex:
        while todo:
            deeper = []
            for h in ex.map(lambda k: s.get(f"{ROOT}/{ept}/ept-hierarchy/{k}.json", timeout=90).json(), todo):
                for n, c in h.items():
                    if int(n.split("-")[0]) > depth or not touches(n):
                        continue
                    if c == -1:
                        deeper.append(n)
                    elif c > 0:
                        out[n] = c
            todo = deeper
    return out


def work(args):
    """One patch of ground: its nodes, straight into the shared rasters"""
    ept, nodes, origin, x0, z0, cols, rows, names = args
    shm = {k: shared_memory.SharedMemory(name=v) for k, v in names.items()}
    top = np.ndarray((rows * cols,), np.float32, shm["top"].buf)
    ground = np.ndarray((rows * cols,), np.float32, shm["ground"].buf)
    first = np.ndarray((rows * cols,), np.uint16, shm["first"].buf)
    many = np.ndarray((rows * cols,), np.uint16, shm["many"].buf)
    m_lat, m_lon = frame(origin)
    s = session()
    n = 0

    def get(k):
        r = s.get(f"{ROOT}/{ept}/ept-data/{k}.laz", timeout=120)
        r.raise_for_status()
        return r.content

    with ThreadPoolExecutor(8) as ex:
        for buf in ex.map(get, nodes):
            las = laspy.read(io.BytesIO(buf), laz_backend=laspy.LazBackend.Lazrs)
            cls = np.asarray(las.classification)
            keep = ~np.isin(cls, SKIP)
            x = np.asarray(las.x)[keep]
            y = np.asarray(las.y)[keep]
            z = np.asarray(las.z)[keep].astype(np.float32)
            cls = cls[keep]
            lon = np.degrees(x / R)
            lat = np.degrees(2 * np.arctan(np.exp(y / R)) - np.pi / 2)
            c = np.floor((lon - origin["lon"]) * m_lon - x0).astype(np.int64)
            r = np.floor(-(lat - origin["lat"]) * m_lat - z0).astype(np.int64)
            ok = (c >= 0) & (r >= 0) & (c < cols) & (r < rows) & (z > -20) & (z < 600)
            at = (r * cols + c)[ok]
            z = z[ok]
            np.maximum.at(top, at, z)
            g = cls[ok] == 2
            np.minimum.at(ground, at[g], z[g])
            rn = np.asarray(las.return_number)[keep][ok]
            nr = np.asarray(las.number_of_returns)[keep][ok]
            np.add.at(first, at[rn == 1], 1)
            np.add.at(many, at[nr > 1], 1)
            n += len(at)
    for m in shm.values():
        m.close()
    return n


def main():
    ident = sys.argv[1]
    loc = json.loads((HERE / "locations" / f"{ident}.json").read_text())
    if "lidar" not in loc:
        raise SystemExit(f'locations/{ident}.json names no "lidar"')
    ept, depth = loc["lidar"]["ept"], loc["lidar"].get("depth", 8)
    b = loc["bbox"]
    origin = loc.get("origin") or {"lat": (b["south"] + b["north"]) / 2, "lon": (b["west"] + b["east"]) / 2}
    m_lat, m_lon = frame(origin)
    x0 = math.floor((b["west"] - origin["lon"]) * m_lon)
    x1 = math.ceil((b["east"] - origin["lon"]) * m_lon)
    z0 = math.floor(-(b["north"] - origin["lat"]) * m_lat)
    z1 = math.ceil(-(b["south"] - origin["lat"]) * m_lat)
    cols, rows = x1 - x0, z1 - z0
    out = HERE / "cache" / ident / "lidar"
    out.mkdir(parents=True, exist_ok=True)

    s = session()
    head = s.get(f"{ROOT}/{ept}/ept.json", timeout=60).json()
    bx0, by0, _, bx1, by1, _ = head["bounds"]
    side = bx1 - bx0
    merc = lambda lat, lon: (R * math.radians(lon), R * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)))
    wx, wy = merc(b["south"], b["west"])
    ex_, ey = merc(b["north"], b["east"])

    def touches(k):
        d, i, j, _ = map(int, k.split("-"))
        w = side / 2**d
        return bx0 + i * w < ex_ and bx0 + (i + 1) * w > wx and by0 + j * w < ey and by0 + (j + 1) * w > wy

    t0 = time.time()
    nodes = hierarchy(s, ept, depth, touches)
    print(f"{ident}: {len(nodes)} nodes, {sum(nodes.values()) / 1e6:.0f}M points to depth {depth}", flush=True)

    size = cols * rows
    shms = {k: shared_memory.SharedMemory(create=True, size=size * n) for k, n in (("top", 4), ("ground", 4), ("first", 2), ("many", 2))}
    arr = {k: np.ndarray((size,), t, shms[k].buf) for k, t in (("top", np.float32), ("ground", np.float32), ("first", np.uint16), ("many", np.uint16))}
    arr["top"][:] = -np.inf
    arr["ground"][:] = np.inf
    arr["first"][:] = 0
    arr["many"][:] = 0
    names = {k: v.name for k, v in shms.items()}
    try:
        # patches of ground that share no cell but along their edges: the few
        # nodes bigger than a patch go first, alone
        SPLIT = 5
        patches = {}
        big = []
        for k in nodes:
            d, i, j, _ = map(int, k.split("-"))
            if d < SPLIT:
                big.append(k)
            else:
                patches.setdefault((i >> (d - SPLIT), j >> (d - SPLIT)), []).append(k)
        job = lambda ks: (ept, ks, origin, x0, z0, cols, rows, names)
        done = work(job(big)) if big else 0
        # (started afresh, not forked: the decoder's threads don't live through a fork, and it hangs)
        with ProcessPoolExecutor(4, mp_context=get_context("spawn")) as ex:
            for k, n in enumerate(ex.map(work, [job(v) for v in sorted(patches.values(), key=len, reverse=True)])):
                done += n
                if k % 25 == 24:
                    print(f"  {k + 1}/{len(patches)} patches, {done / 1e6:.0f}M points, {time.time() - t0:.0f}s", flush=True)
        for k, a in arr.items():
            a = a.reshape(rows, cols)
            if a.dtype == np.float32:
                a = np.where(np.isfinite(a), a, np.nan)
            else:
                a = np.minimum(a, 255).astype(np.uint8)
            np.save(out / f"{k}.npy", a)
    finally:
        for m in shms.values():
            m.close()
            m.unlink()
    (out / "grid.json").write_text(json.dumps({"x0": x0, "z0": z0, "cols": cols, "rows": rows, "cell": 1, "ept": ept}))
    print(f"done: {done / 1e6:.0f}M points in {time.time() - t0:.0f}s, {cols} x {rows} cells")


if __name__ == "__main__":
    main()
