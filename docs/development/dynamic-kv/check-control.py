"""AURVETRA. Run with the bundled Strata interpreter and prepared control directory."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(sys.argv[1]).resolve()))
from serve import muse_kind  # noqa: E402

for width, height, rows in (
    (640, 176, 132),
    (176, 640, 132),
    (896, 896, 1024),
    (100, 100, 64),
    (2000, 1000, 990),
    (1000, 2000, 990),
):
    actual = muse_kind.projected_rows(width, height)
    if actual != rows:
        raise AssertionError((width, height, rows, actual))
for width in (1, 12, 27, 28, 29, 222, 224, 225, 896, 897, 4096, 8192):
    for height in range(1, 8193, 37):
        assert 0 < muse_kind.projected_rows(width, height) <= 1024
print("Glimmer image grid checks passed")
