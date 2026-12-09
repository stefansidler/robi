"""Little floor finds; all dimensions and rotations are in game coordinates."""

from math import cos, pi, sin

from lib.axes import to_game
from lib.materials import mat
from lib.registry import asset
from lib.shapes import extrude, sphere, torus


def _biscuit(outline, height, flecks, crust, crumb):
    base = mat("Crust", crust)
    inside = mat("Crumb", crumb)
    chip = mat("ToastyBits", "#A76E45")
    biscuit = extrude(outline, height, at=(0, height / 2, 0), bevel=0.034, material=base)
    biscuit.data.materials.append(inside)
    for face in biscuit.data.polygons:
        if to_game(face.normal)[1] > 0.64:
            face.material_index = 1
    for x, z in flecks:
        sphere(0.033, (x, height, z), scale=(1.1, 0.56, 1), segments=6, material=chip)


@asset("collect_crumb_a", "collectible")
def cookie_chunk():
    _biscuit(
        [(-0.2, -0.07), (-0.12, -0.16), (0.06, -0.15), (0.20, -0.04),
         (0.14, 0.13), (-0.03, 0.17), (-0.18, 0.09)],
        0.105, [(-0.075, -0.035), (0.055, 0.055)], "crumb_dark", "crumb",
    )


@asset("collect_crumb_b", "collectible")
def bread_corner():
    _biscuit(
        [(-0.22, 0.085), (-0.17, -0.10), (-0.10, -0.16), (0.21, 0.015),
         (0.18, 0.11), (-0.03, 0.15)],
        0.13, [(-0.09, 0.032)], "crumb", "crumb_light",
    )


@asset("collect_crumb_c", "collectible")
def nibbled_biscuit():
    _biscuit(
        [(-0.22, 0.055), (-0.19, -0.085), (-0.10, -0.17), (0.065, -0.16),
         (0.19, -0.075), (0.205, 0.05), (0.10, 0.035), (0.06, 0.125), (-0.10, 0.16)],
        0.095, [(-0.065, -0.055), (0.07, -0.065)], "#CB884E", "#EAAF71",
    )


@asset("collect_dustbunny", "collectible")
def dust_bunny():
    fluff = mat("Fluff", "dust", rough=0.8)
    light = mat("FluffTips", "#E2DED4", rough=0.8)
    eyes = mat("ButtonEyes", "ink")
    sphere(0.16, (0, 0.15, 0.012), scale=(1.1, 0.94, 1), segments=9, material=fluff)
    for x, y, z, r in (
        (-0.135, 0.095, 0.025, 0.091), (0.132, 0.092, -0.02, 0.097),
        (0.016, 0.098, -0.12, 0.094), (-0.07, 0.24, -0.045, 0.071),
    ):
        sphere(r, (x, y, z), segments=7, material=light if y > 0.2 else fluff)
    for x in (-0.066, 0.066):
        sphere(0.033, (x, 0.215, 0.138), segments=7, material=eyes)


@asset("collect_cereal", "collectible")
def cereal_loop():
    dough = mat("HoneyLoop", "cereal", rough=0.78)
    toast = mat("HoneySpecks", "#FFD57A", rough=0.78)
    torus(0.15, 0.065, (0, 0.063, 0), major_segments=18, minor_segments=8,
          scale=(1.06, 0.92, 0.98), material=dough)
    for x, z in [(-0.10, -0.11), (0.145, 0.02)]:
        sphere(0.032, (x, 0.115, z), scale=(1.26, 0.54, 0.83), segments=7, material=toast)


def _badge(name, outline, color, highlight, glow):
    edge = mat(name + "Edge", color, emissive=True, strength=glow)
    face = mat(name + "Face", highlight, emissive=True, strength=glow)
    # Tilt the face toward the camera, so the silhouette reads from above and from the front.
    tilt = 0.38
    extrude(outline, 0.1, bevel=0.025, rot=(tilt, 0, 0), material=edge)
    extrude([(x * 0.80, z * 0.80) for x, z in outline], 0.038,
            at=(0, 0.052 * cos(tilt), 0.052 * sin(tilt)), bevel=0.015, segments=1,
            rot=(tilt, 0, 0), material=face)


@asset("collect_star", "collectible")
def soft_star():
    rays = []
    for i in range(10):
        r = 0.25 if i % 2 == 0 else 0.144
        rays.append((r * sin(pi * i / 5), -r * cos(pi * i / 5)))
    _badge("Star", rays, "gold", "#FFE489", 0.6)


@asset("collect_bolt", "collectible")
def charging_bolt():
    _badge("Bolt", [(-0.04, -0.24), (0.16, -0.24), (0.062, -0.04), (0.18, -0.04),
                    (-0.11, 0.24), (-0.062, 0.048), (-0.175, 0.048)],
           "orange", "sunny_yellow", 0.5)
