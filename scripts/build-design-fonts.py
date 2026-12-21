# /// script
# requires-python = ">=3.10"
# dependencies = ["fonttools==4.69.1", "truststore==0.10.5"]
# ///
"""Builds design/fonts/: one static TTF per weight in FontWeightScale for each family.

The web ships latin-subset variable woff2 files (src/app/fonts). The mobile app needs static,
full-charset TTFs, so this instances them from the upstream variable fonts in google/fonts at a
pinned commit. Run once with `npm run design:fonts` (needs network) and commit the output; the drift
test only reads the committed files.
"""

import io
import re
import urllib.parse
import urllib.request
from pathlib import Path

import truststore
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

# Use the OS certificate store: Python 3.13 rejects some corporate and proxy CA certificates.
truststore.inject_into_ssl()

GOOGLE_FONTS_COMMIT = "ba5b6e57f9ba58c967fbe54dafb5eaa12fcc77c9"
RAW_BASE = f"https://raw.githubusercontent.com/google/fonts/{GOOGLE_FONTS_COMMIT}/ofl"

ROOT = Path(__file__).resolve().parent.parent
OUTPUT = ROOT / "design" / "fonts"

# Names and values mirror FontWeightScale in src/lib/size-tokens.ts.
WEIGHTS = {"Regular": 400, "Medium": 500, "Semibold": 600, "Bold": 700, "Extrabold": 800}

# (family, file stem, upstream directory, upstream file, extra axis pins)
FAMILIES = [
    ("Manrope", "Manrope", "manrope", "Manrope[wght].ttf", {}),
    ("DM Sans", "DMSans", "dmsans", "DMSans[opsz,wght].ttf", {"opsz": 14}),
    ("JetBrains Mono", "JetBrainsMono", "jetbrainsmono", "JetBrainsMono[wght].ttf", {}),
]


# Seconds to wait on the network before giving up, so a stalled connection fails instead of hanging.
REQUEST_TIMEOUT_SECONDS = 60


def download(directory: str, name: str) -> bytes:
    url = f"{RAW_BASE}/{directory}/{urllib.parse.quote(name)}"
    with urllib.request.urlopen(url, timeout=REQUEST_TIMEOUT_SECONDS) as response:  # noqa: S310 - pinned https URL
        return response.read()


def set_names(font: TTFont, family: str, stem: str, weight_name: str) -> None:
    full = family if weight_name == "Regular" else f"{family} {weight_name}"
    table = font["name"]
    # Drop variable-font-only names and the old PostScript/full names, then write the static ones.
    table.names = [record for record in table.names if record.nameID not in (1, 2, 3, 4, 6, 16, 17, 25)]
    for platform, encoding, language in ((3, 1, 0x409), (1, 0, 0)):
        table.setName(full, 1, platform, encoding, language)
        table.setName("Regular", 2, platform, encoding, language)
        table.setName(f"{stem}-{weight_name};static", 3, platform, encoding, language)
        table.setName(full, 4, platform, encoding, language)
        table.setName(f"{stem}-{weight_name}", 6, platform, encoding, language)
        table.setName(family, 16, platform, encoding, language)
        table.setName(weight_name, 17, platform, encoding, language)


def build() -> None:
    OUTPUT.mkdir(parents=True, exist_ok=True)
    for family, stem, directory, upstream, pins in FAMILIES:
        variable_bytes = download(directory, upstream)
        (OUTPUT / f"OFL-{stem}.txt").write_bytes(download(directory, "OFL.txt"))
        for weight_name, weight in WEIGHTS.items():
            font = TTFont(io.BytesIO(variable_bytes))
            instance = instantiateVariableFont(font, {"wght": weight, **pins})
            set_names(instance, family, stem, weight_name)
            instance["OS/2"].usWeightClass = weight
            target = OUTPUT / f"{stem}-{weight_name}.ttf"
            instance.save(target)
            print(f"wrote {target.relative_to(ROOT)}")


if __name__ == "__main__":
    build()
