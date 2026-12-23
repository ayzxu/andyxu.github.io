#!/usr/bin/env python3
"""fetch-dem: a location's bare ground at a metre, from the USGS.

For a location that names one of the USGS's 1 m elevation projects:

    "dem": "CA_SanFrancisco_B23"

this gets the project's GeoTIFFs from S3 (public domain), and lays them out in
the location's own frame, 2 m a cell, in cache/<id>/dem.npy (metres above sea
level, NaN where the project doesn't reach) with dem.json beside it.
build-world.mjs takes its ground from that, and from the terrain tiles
wherever it stops.

    pip install numpy rasterio requests
    python3 tools/world/fetch-dem.py <id>"""

import json
import math
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import rasterio
import requests
from rasterio.transform import Affine
from rasterio.warp import Resampling, reproject, transform_bounds

HERE = Path(__file__).resolve().parent
UA = {"User-Agent": "world-builder/1.0"}
BUCKET = "https://prd-tnm.s3.amazonaws.com"
CELL = 2


def main():
    ident = sys.argv[1]
    loc = json.loads((HERE / "locations" / f"{ident}.json").read_text())
    b = loc["bbox"]
    origin = loc.get("origin") or {"lat": (b["south"] + b["north"]) / 2, "lon": (b["west"] + b["east"]) / 2}
    m_lat, m_lon = 110_540, 111_320 * math.cos(math.radians(origin["lat"]))
    cache = HERE / "cache" / ident
    tifs = cache / "dem"
    tifs.mkdir(parents=True, exist_ok=True)
    prefix = f"StagedProducts/Elevation/1m/Projects/{loc['dem']}/TIFF/"
    keys = re.findall(r"<Key>([^<]+\.tif)</Key>", requests.get(f"{BUCKET}/", params={"prefix": prefix}, headers=UA, timeout=60).text)

    def get(key):
        out = tifs / key.split("/")[-1]
        if not out.exists():
            with requests.get(f"{BUCKET}/{key}", headers=UA, stream=True, timeout=120) as r:
                r.raise_for_status()
                part = out.with_suffix(".part")
                with open(part, "wb") as f:
                    for c in r.iter_content(1 << 20):
                        f.write(c)
                part.rename(out)
        return out

    with ThreadPoolExecutor(4) as ex:
        files = list(ex.map(get, keys))

    # a little past the region, for the ring of ground beyond the last chunks
    pad = 400
    x0 = math.floor((b["west"] - origin["lon"]) * m_lon) - pad
    x1 = math.ceil((b["east"] - origin["lon"]) * m_lon) + pad
    z0 = math.floor(-(b["north"] - origin["lat"]) * m_lat) - pad
    z1 = math.ceil(-(b["south"] - origin["lat"]) * m_lat) + pad
    cols, rows = (x1 - x0) // CELL, (z1 - z0) // CELL
    # the frame is degrees scaled to metres, so it's a grid in degrees
    to = Affine(CELL / m_lon, 0, origin["lon"] + x0 / m_lon, 0, -CELL / m_lat, origin["lat"] - z0 / m_lat)
    out = np.full((rows, cols), np.nan, np.float32)
    for f in files:
        with rasterio.open(f) as src:
            w, s, e, n = transform_bounds(src.crs, "EPSG:4326", *src.bounds)
            if w > b["east"] or e < b["west"] or s > b["north"] or n < b["south"]:
                continue
            tile = np.full((rows, cols), np.nan, np.float32)
            reproject(rasterio.band(src, 1), tile, src_nodata=src.nodata, dst_transform=to, dst_crs="EPSG:4326", dst_nodata=np.nan, resampling=Resampling.average, num_threads=2)
            hole = np.isnan(out)
            out[hole] = tile[hole]
            print(f"  {f.name}: {np.isfinite(tile).sum() * CELL * CELL / 1e6:.1f} km2", flush=True)
    np.save(cache / "dem.npy", out)
    (cache / "dem.json").write_text(json.dumps({"x0": x0, "z0": z0, "cols": cols, "rows": rows, "cell": CELL}))
    known = np.isfinite(out)
    print(f"{ident}: {cols} x {rows} at {CELL} m, {known.mean() * 100:.0f}% covered, {np.nanmin(out):.1f} to {np.nanmax(out):.1f} m")


if __name__ == "__main__":
    main()
