"""Colors: sRGB hex -> linear conversion and the shared toy PALETTE (see lib/__init__.py for the style guide)."""

from __future__ import annotations

import re

# Names are what authors use: mat("BodyPaint", "sky_blue") or mat("Cushion", PALETTE["fabric_teal"]).
# Values are the sRGB hex colors from the visual style guide (soft saturated pastels, matte plastic).
PALETTE: dict[str, str] = {
    # --- neutrals (never pure black / pure white) ---
    "warm_white": "#F6F4EF",  # trim, bumpers, fences, "white"
    "eye_white": "#FBFBF8",
    "ink": "#2B3440",  # "black": wheels, brushes, lenses, dark parts
    "charcoal": "#4A5568",  # lighter dark grey
    "pupil": "#1F2933",
    "grey_light": "#D5D9DE",
    "grey": "#9AA5B1",
    # --- hero colors (the game tints BodyPaint; these are the defaults) ---
    "sky_blue": "#4FC3F7",  # vacuum body
    "fresh_green": "#7ED957",  # mower body
    # --- friendly pastels / accents ---
    "mint": "#8EE3C2",
    "sunny_yellow": "#FFD54F",
    "gold": "#FFC93C",
    "coral": "#FF8A65",
    "lavender": "#B39DDB",
    "rose": "#F48FB1",
    "teal": "#4DB6AC",
    "red": "#EF5350",
    "orange": "#FFA726",
    "sand": "#EBD9A8",
    # --- LED / beacon states (use as emissive colors) ---
    "led_green": "#3DDC84",
    "led_orange": "#FFA726",
    "led_warm": "#FFF3C4",
    # --- wood ---
    "wood": "#C98F5B",
    "wood_dark": "#A9744A",
    "wood_light": "#E3B98A",
    # --- fabric ---
    "fabric_teal": "#4DB6AC",
    "fabric_coral": "#FF8A65",
    "fabric_mustard": "#FFD54F",
    "fabric_lilac": "#B39DDB",
    "rug_cream": "#F5E6C8",
    # --- kitchen ---
    "kitchen_white": "#F5F5F5",
    "steel": "#B0BEC5",
    "fridge_blue": "#90CAF9",
    # --- kids' room ---
    "block_red": "#EF5350",
    "block_yellow": "#FFEE58",
    "block_blue": "#42A5F5",
    "block_green": "#66BB6A",
    "teddy": "#C79A6B",
    # --- collectibles ---
    "crumb": "#D9A066",
    "crumb_light": "#E8C48F",
    "crumb_dark": "#B97A45",
    "dust": "#CFCBC4",
    "cereal": "#F2B544",
    # --- garden ---
    "leaf": "#43A047",
    "leaf_light": "#66BB6A",
    "leaf_dark": "#2E7D32",
    "bark": "#8D6E63",
    "stone": "#B0A99F",
    "water": "#4FC3F7",
    "soil": "#8B6B4A",
    "flower_pink": "#F06292",
    "flower_yellow": "#FFD54F",
    "flower_purple": "#9575CD",
    "play_red": "#EF5350",
    "play_yellow": "#FFD54F",
    "play_blue": "#42A5F5",
}

_HEX = re.compile(r"^#?([0-9a-fA-F]{6})$")


def srgb_to_linear(c: float) -> float:
    """One sRGB channel (0..1) -> linear."""
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_to_linear(h: str) -> tuple[float, float, float]:
    """'#RRGGBB' (sRGB) -> linear (r, g, b), the space Blender materials use."""
    m = _HEX.match(h.strip())
    if not m:
        raise ValueError(f"bad hex color {h!r}; expected '#RRGGBB'")
    v = m.group(1)
    return tuple(srgb_to_linear(int(v[i : i + 2], 16) / 255.0) for i in (0, 2, 4))  # type: ignore[return-value]


def color(c) -> tuple[float, float, float]:
    """Resolve a PALETTE key, a '#RRGGBB' string or an sRGB (r, g, b) float tuple to LINEAR (r, g, b)."""
    if isinstance(c, str):
        if c in PALETTE:
            return hex_to_linear(PALETTE[c])
        try:
            return hex_to_linear(c)
        except ValueError:
            raise ValueError(f"unknown color {c!r}: not a PALETTE key ({', '.join(sorted(PALETTE))}) nor '#RRGGBB'") from None
    r, g, b = c
    return (srgb_to_linear(float(r)), srgb_to_linear(float(g)), srgb_to_linear(float(b)))
