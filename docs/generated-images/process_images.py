"""Convert generated PNG illustrations to spec-compliant JPEGs.

- Crops the bottom watermark strip.
- Resizes so the long edge is at most 1200 px.
- Saves as JPEG, reducing quality until the file is <= 200 KiB.
"""

import sys
from pathlib import Path

from PIL import Image

SAMPLES = Path(r"c:\Projects\OpenEDU\docs\generated-images\samples")


def convert(src: Path, dst: Path, crop_bottom: int = 70, max_edge: int = 1200) -> None:
    im = Image.open(src).convert("RGB")
    w, h = im.size
    im = im.crop((0, 0, w, h - crop_bottom))
    w, h = im.size
    if max(w, h) > max_edge:
        scale = max_edge / max(w, h)
        im = im.resize((round(w * scale), round(h * scale)), Image.LANCZOS)

    for quality in (88, 85, 82, 79, 76, 73, 70, 65, 60, 55, 50):
        im.save(dst, "JPEG", quality=quality, optimize=True, progressive=True)
        size = dst.stat().st_size
        if size <= 200 * 1024:
            print(f"{dst.name}: {im.size}, q={quality}, {size / 1024:.1f} KiB")
            return

    raise RuntimeError(f"Cannot fit {dst.name} under 200 KiB")


def main() -> None:
    sources = sorted(SAMPLES.glob("*.png"), key=lambda p: p.stat().st_mtime)
    if len(sources) != 2:
        print(f"Expected 2 sample PNGs, found {len(sources)}", file=sys.stderr)
        sys.exit(1)
    for src, name in zip(sources, ("0.jpeg", "2.jpeg")):
        convert(src, SAMPLES / name)


if __name__ == "__main__":
    main()
