"""Author models in game axes: x right, y up, z front. Sizes are full widths, positions are centers.

    from lib import asset, box, mat, rounded_box

    @asset("toy_stool", "indoor", colliders=[box(0, 0, .35, .35)])
    def stool():
        rounded_box((.7, .45, .7), at=(0, .225, 0), bevel=.07, material=mat("Wood", "wood"))

Put builders in robots.py, docks.py, collectibles.py, props_indoor.py or props_garden.py.
Create geometry/materials only inside the decorated builder. All shapes take name, at, material,
rot (XYZ Euler, radians), scale, pivot (absolute), parent, keep and extras. The exporter bakes
rotation/scale so animated nodes start with identity axes. Reuse mat(name, palette_key) or pass
an sRGB hex; see colors.PALETTE. Props/collectibles merge by material unless keep=True.
Omit prop colliders for a footprint box, pass [] for drive-over, use explicit boxes/circles for
partial footprints. A station must declare wall boxes and call park_spot(x, z).

Run `npm run assets <id or module>`; `npm run assets:preview -- <id>` adds two inspection PNGs.
"""

from .axes import deg, to_blender, to_game
from .colors import PALETTE, hex_to_linear, srgb_to_linear
from .materials import mat
from .parts import empty, park_spot, place, pos, rename, set_extras, set_parent
from .registry import asset, box, circle
from .shapes import capsule, cone, cylinder, dome, extrude, join, lathe, mesh, mirror_x, rounded_box, sphere, torus, wedge
