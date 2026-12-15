#!/usr/bin/env python3
"""make_thumbs: small copies of the photos for thumbnails.

    python3 tools/thumbs/make_thumbs.py          # make any that are missing
    python3 tools/thumbs/make_thumbs.py --force  # remake them all (after replacing a photo)

The windows show photos as thumbnails at most 320 CSS pixels wide and 240
high (4:3, cropped to fill; see .thumb in App.css), so every photo over
MIN_BYTES under src/assets gets a copy beside it, `name.thumb.webp`, big
enough to cover a 640 x 480 box: sharp on a 2x screen at full size, and
on a 3x phone, where thumbnails are half the window. The windows pick
these up through src/lib/thumbs.ts; enlarging still opens the original.

Needs Python 3 with Pillow. Run it after adding or replacing a photo and
commit what it writes.
"""

import io
import sys
from pathlib import Path

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[2] / "src" / "assets"
BOX = (640, 480)
MIN_BYTES = 60_000
QUALITY = 80
PHOTO = {".webp", ".jpg", ".jpeg", ".png"}


def photos():
    for path in sorted(ROOT.rglob("*")):
        if path.suffix.lower() in PHOTO and not path.name.endswith(".thumb.webp") and path.stat().st_size > MIN_BYTES:
            yield path


def thumb_bytes(path: Path) -> bytes:
    with Image.open(path) as im:
        im = ImageOps.exif_transpose(im)
        w, h = im.size
        scale = min(1.0, max(BOX[0] / w, BOX[1] / h))
        size = (max(1, round(w * scale)), max(1, round(h * scale)))
        if size != im.size:
            im = im.resize(size, Image.LANCZOS)
        if im.mode not in ("RGB", "RGBA"):
            im = im.convert("RGBA" if "A" in im.getbands() else "RGB")
        out = io.BytesIO()
        im.save(out, "WEBP", quality=QUALITY, method=6)
        return out.getvalue()


def main() -> int:
    force = "--force" in sys.argv
    stale = []
    before = after = 0
    for path in photos():
        thumb = path.with_name(path.stem + ".thumb.webp")
        before += path.stat().st_size
        if thumb.exists() and not force:
            after += thumb.stat().st_size
            continue
        stale.append(thumb)
        data = thumb_bytes(path)
        thumb.write_bytes(data)
        after += len(data)
    print(f"{len(stale)} written; photos {before / 1e6:.1f} MB, thumbnails {after / 1e6:.2f} MB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
