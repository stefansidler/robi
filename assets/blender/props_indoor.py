"""Toy-scale, dollhouse furniture. A drive-over rug or threshold is deliberately not a solid box."""

from math import cos, pi, sin

from lib.axes import to_game
from lib.materials import mat
from lib.registry import asset, box, circle
from lib.shapes import capsule, cylinder, extrude, lathe, rounded_box, sphere


def _box(size, at, material, radius=0.055, **kw):
    return rounded_box(size, at, bevel=radius, material=material, **kw)


def _legs(dx, dz, w, h, material):
    for x in (-dx, dx):
        for z in (-dz, dz):
            _box((w, h, w), (x, h / 2, z), material, w * 0.24)


def _seat(width, depth, seat_count, upholstery, cushion_color, pillow_color):
    fabric = mat("Upholstery", upholstery, rough=0.76)
    cushion = mat("SeatPads", cushion_color, rough=0.78)
    pillow = mat("ThrowPillow", pillow_color, rough=0.8)
    wood = mat("Plinth", "wood_dark")
    _box((width - 0.28, 0.17, depth - 0.22), (0, 0.085, 0), wood)
    _box((width - 0.04, 0.33, depth - 0.05), (0, 0.30, 0), fabric, 0.12)
    _box((width - 0.14, 0.74, 0.34), (0, 0.66, -depth / 2 + 0.17), fabric, 0.14)
    for s in (-1, 1):
        _box((0.26, 0.46, depth - 0.06), (s * (width / 2 - 0.13), 0.52, 0.03), fabric, 0.11)
    pad_w = (width - 0.54) / seat_count
    for i in range(seat_count):
        x = (i - (seat_count - 1) / 2) * pad_w
        _box((pad_w - 0.022, 0.225, depth - 0.33), (x, 0.485, 0.15), cushion, 0.10)
    _box((0.49, 0.40, 0.19), (-width / 2 + 0.54, 0.75, -depth / 2 + 0.38),
         pillow, 0.087, rot=(-0.26, -0.07, 0.23))


@asset("sofa", "indoor")
def sofa():
    _seat(3.2, 1.3, 3, "fabric_teal", "#79CFC3", "fabric_mustard")


@asset("armchair", "indoor")
def armchair():
    _seat(1.4, 1.4, 1, "fabric_coral", "#FFB28C", "fabric_lilac")


@asset("coffee_table", "indoor")
def coffee_table():
    wood = mat("TableLegs", "wood_dark")
    top = mat("MapleTop", "wood_light")
    cover = mat("BookCloth", "fabric_teal")
    paper = mat("BookPages", "rug_cream")
    _legs(0.65, 0.31, 0.17, 0.40, wood)
    _box((1.80, 0.15, 1.0), (0, 0.43, 0), top, 0.072)
    for w, h, d, y, m in [(0.51, 0.045, 0.38, 0.527, cover), (0.48, 0.059, 0.355, 0.568, paper),
                           (0.51, 0.045, 0.38, 0.614, cover)]:
        _box((w, h, d), (-0.25, y, -0.08), m, 0.018, rot=(0, -0.20, 0))


@asset("tv_stand", "indoor")
def tv_stand():
    wood = mat("Maple", "wood_light")
    trim = mat("TVFrame", "charcoal")
    sky = mat("ScreenSky", "#85CEDB", emissive=True, strength=0.13)
    sun = mat("ScreenSun", "sunny_yellow")
    _box((1.77, 0.14, 0.48), (0, 0.07, 0), trim)
    _box((2.02, 0.38, 0.62), (0, 0.29, 0), wood, 0.08)
    _box((0.59, 0.105, 0.32), (0, 0.525, -0.055), trim, 0.05)
    _box((1.59, 0.81, 0.15), (0, 0.947, -0.052), trim, 0.07, rot=(-0.17, 0, 0))
    _box((1.45, 0.67, 0.055), (0, 0.964, 0.044), sky, 0.026, rot=(-0.17, 0, 0))
    cylinder(0.122, 0.032, (-0.46, 1.066, 0.065), axis="z", segments=14, bevel=0.01,
             rot=(-0.17, 0, 0), material=sun)
    for x in (-0.54, 0.54):
        _box((0.27, 0.065, 0.09), (x, 0.30, 0.308), trim, 0.032)


@asset("bookshelf", "indoor", tags=["tall"])
def bookshelf():
    wood = mat("Beech", "wood_light")
    colors = [mat("TealBooks", "fabric_teal"), mat("CoralBooks", "fabric_coral"),
              mat("LilacBooks", "fabric_lilac")]
    _box((1.54, 1.89, 0.11), (0, 1.0, -0.193), wood)
    for x in (-0.732, 0.732):
        _box((0.136, 2.04, 0.5), (x, 1.02, 0), wood, 0.063)
    for y in (0.09, 0.72, 1.36, 1.98):
        _box((1.6, 0.13, 0.51), (0, y, 0), wood)
    for row, heights in enumerate(((0.41, 0.48, 0.36), (0.39, 0.46, 0.42), (0.42, 0.36, 0.44))):
        left = (-0.49, -0.22, -0.45)[row]
        for i, h in enumerate(heights):
            _box((0.205, h, 0.34), (left + 0.215 * i, (0.154, 0.784, 1.424)[row] + h / 2, 0.032),
                 colors[(row + i) % 3], 0.037)
    _box((0.61, 0.115, 0.31), (0.16, 2.10, 0.01), colors[0], 0.04, rot=(0, -0.10, 0))


def _round_rect(w, d, r):
    points = []
    for cx, cz, angle in ((w / 2 - r, d / 2 - r, 0), (-w / 2 + r, d / 2 - r, pi / 2),
                          (-w / 2 + r, -d / 2 + r, pi), (w / 2 - r, -d / 2 + r, 1.5 * pi)):
        for k in range(5):
            a = angle + k * pi / 8
            points.append((cx + r * cos(a), cz + r * sin(a)))
    return points


@asset("rug_rect", "indoor", colliders=[], tags=["drive_over"])
def woven_rug():
    border = mat("RugBinding", "fabric_teal", rough=0.8)
    wool = mat("WovenCream", "rug_cream", rough=0.8)
    for w, d, r, depth, y, m in ((3.0, 2.0, 0.24, 0.033, 0.0165, border),
                                  (2.79, 1.79, 0.16, 0.012, 0.035, wool)):
        extrude(_round_rect(w, d, r), depth, at=(0, y, 0), bevel=0.005, segments=1, material=m)
    for x in (-1.13, 1.13):
        _box((0.095, 0.012, 1.35), (x, 0.04, 0), border, 0.005)


@asset("rug_round", "indoor", colliders=[], tags=["drive_over"])
def petal_rug():
    border = mat("PetalBinding", "fabric_lilac", rough=0.8)
    wool = mat("WovenCream", "rug_cream", rough=0.8)
    center = mat("Marigold", "fabric_mustard", rough=0.8)
    cylinder(1.50, 0.033, (0, 0.0165, 0), bevel=0.012, segments=32, material=border)
    cylinder(1.36, 0.012, (0, 0.036, 0), segments=32, material=wool)
    for i in range(6):
        a = i * pi / 3
        cylinder(0.225, 0.012, (0.39 * sin(a), 0.042, 0.39 * cos(a)), segments=14,
                 scale=(0.82, 1, 1.25), rot=(0, a, 0), material=border)
    cylinder(0.215, 0.012, (0, 0.049, 0), segments=18, material=center)


@asset("plant", "indoor", colliders=[circle(0, 0, 0.32)])
def houseplant():
    pot = mat("Terracotta", "fabric_coral")
    band = mat("CeramicBand", "rug_cream")
    green = mat("Leaves", "leaf")
    pale = mat("NewLeaves", "leaf_light")
    cylinder(0.24, 0.48, (0, 0.24, 0), r2=0.32, segments=14, bevel=0.037, material=pot)
    cylinder(0.33, 0.09, (0, 0.456, 0), segments=14, bevel=0.027, material=band)
    for i in range(5):
        a = 2 * pi * i / 5
        # A leaf grows outwards from the pot; yaw turns the same local leaf around the stem.
        lathe([(0, -0.34), (0.13, -0.13), (0.14, 0.08), (0.082, 0.24), (0, 0.34)],
              at=(0.18 * cos(a), 0.72, -0.18 * sin(a)), segments=9, scale=(1, 1, 0.52),
              rot=(0, a, -0.53), material=green if i % 2 else pale)
    sphere(0.17, (0.005, 0.92, -0.025), scale=(0.71, 1.7, 0.61), segments=10, material=green)


@asset("floor_lamp", "indoor", colliders=[circle(0, 0, 0.28)])
def floor_lamp():
    base = mat("CeramicBase", "fabric_teal")
    wood = mat("LampStem", "wood_light")
    shade = mat("HoneyShade", "fabric_mustard", rough=0.78)
    cap = mat("ShadeBinding", "rug_cream")
    cylinder(0.28, 0.10, (0, 0.05, 0), segments=18, bevel=0.035, material=base)
    cylinder(0.058, 1.30, (0, 0.74, 0), segments=12, material=wood)
    cylinder(0.37, 0.48, (0, 1.53, 0), r2=0.23, segments=18, bevel=0.04, material=shade)
    cylinder(0.375, 0.07, (0, 1.31, 0), r2=0.36, segments=18, bevel=0.022, material=cap)
    sphere(0.067, (0, 1.785, 0), segments=9, material=base)


@asset("dining_table", "indoor")
def dining_table():
    wood = mat("Beech", "wood")
    top = mat("BeechTop", "wood_light")
    china = mat("MintBowl", "fabric_teal")
    apple = mat("Peaches", "fabric_coral")
    _legs(0.94, 0.46, 0.19, 0.80, wood)
    _box((2.4, 0.16, 1.4), (0, 0.82, 0), top, 0.078)
    lathe([(0, 0), (0.14, 0), (0.26, 0.09), (0.28, 0.155), (0.25, 0.17),
           (0.21, 0.115), (0.12, 0.05), (0, 0.05)], at=(0.12, 0.90, -0.05),
          segments=16, material=china)
    for x, z, y in ((-0.09, -0.07, 0), (0.11, -0.06, 0), (0.035, 0.10, 0.025)):
        sphere(0.112, (0.12 + x, 1.026 + y, -0.05 + z), segments=10, material=apple)


@asset("chair", "indoor")
def chair():
    wood = mat("ChairFrame", "wood")
    mint = mat("ChairLacquer", "fabric_teal")
    _legs(0.237, 0.229, 0.112, 0.46, wood)
    _box((0.71, 0.14, 0.70), (0, 0.485, 0), mint, 0.067)
    for x in (-0.23, 0.23):
        _box((0.115, 0.54, 0.114), (x, 0.77, -0.264), wood, 0.045)
    _box((0.69, 0.42, 0.13), (0, 1.085, -0.267), mint, 0.062)


@asset("fridge", "indoor", tags=["tall"])
def fridge():
    blue = mat("IceBlue", "fridge_blue")
    trim = mat("FridgeTrim", "steel", metal=0.18)
    pale = mat("FreezerDoor", "#B6DCFA")
    red = mat("CherryMagnet", "fabric_coral")
    _box((1.10, 0.15, 0.87), (0, 0.075, 0), trim)
    _box((1.20, 2.45, 0.90), (0, 1.345, -0.05), blue, 0.105)
    _box((1.17, 1.44, 0.155), (0, 0.882, 0.423), blue, 0.075)
    _box((1.17, 0.90, 0.155), (0, 2.091, 0.423), pale, 0.075)
    for y, h in ((1.28, 0.41), (1.90, 0.31)):
        _box((0.085, h, 0.105), (-0.421, y, 0.522), trim, 0.04)
    cylinder(0.087, 0.046, (0.255, 2.16, 0.52), axis="z", segments=12, bevel=0.018, material=red)


@asset("counter", "indoor")
def sink_counter():
    front = mat("Cupboards", "kitchen_white")
    worktop = mat("Worktop", "steel", metal=0.2)
    basin = mat("EnamelSink", "#9FCED2")
    pulls = mat("BeechPulls", "wood")
    _box((1.85, 0.13, 0.68), (0, 0.065, 0), pulls)
    _box((1.94, 0.82, 0.74), (0, 0.52, 0), front)
    _box((2.0, 0.13, 0.82), (0, 0.965, 0), worktop)
    for x in (-0.47, 0.47):
        _box((0.88, 0.69, 0.066), (x, 0.53, 0.375), front, 0.03)
        _box((0.245, 0.075, 0.085), (x, 0.72, 0.415), pulls, 0.036)
    _box((0.92, 0.055, 0.55), (-0.24, 1.047, 0.045), front, 0.026)
    _box((0.79, 0.049, 0.43), (-0.24, 1.065, 0.045), basin, 0.024)
    capsule(0.051, 0.35, (-0.24, 1.204, -0.276), segments=10, material=worktop)
    capsule(0.051, 0.26, (-0.24, 1.327, -0.197), axis="z", segments=10, material=worktop)
    for x in (0.42, 0.64):
        _box((0.055, 0.048, 0.44), (x, 1.035, 0), front, 0.023)


@asset("stove", "indoor")
def stove():
    enamel = mat("Enamel", "kitchen_white")
    top = mat("SteelTop", "steel", metal=0.2)
    rings = mat("Cooktop", "charcoal")
    knobs = mat("Dial", "fabric_coral")
    _box((1.23, 0.99, 0.82), (0, 0.495, 0), enamel, 0.07)
    _box((1.27, 0.09, 0.85), (0, 0.978, 0), top, 0.043)
    for x, r in ((-0.30, 0.195), (0.30, 0.156)):
        cylinder(r, 0.047, (x, 1.036, 0), segments=16, bevel=0.019, material=rings)
        cylinder(r * 0.64, 0.036, (x, 1.057, 0), segments=16, bevel=0.013, material=top)
    _box((0.93, 0.41, 0.083), (0, 0.435, 0.415), rings, 0.039)
    _box((0.88, 0.07, 0.11), (0, 0.70, 0.435), top, 0.032)
    for x in (-0.36, 0, 0.36):
        cylinder(0.069, 0.065, (x, 0.84, 0.434), axis="z", segments=10, bevel=0.021, material=knobs)


@asset("bed", "indoor")
def bed():
    wood = mat("Bedstead", "wood")
    sheet = mat("Linen", "rug_cream", rough=0.79)
    quilt = mat("LilacQuilt", "fabric_lilac", rough=0.79)
    stripe = mat("QuiltBand", "#D5C7EE", rough=0.79)
    _box((2.06, 0.36, 2.86), (0, 0.18, 0), wood, 0.11)
    _box((2.2, 0.95, 0.21), (0, 0.51, -1.395), wood, 0.10)
    _box((2.10, 0.32, 2.79), (0, 0.48, 0.07), sheet, 0.14)
    _box((2.16, 0.28, 1.89), (0, 0.62, 0.54), quilt, 0.126)
    _box((2.14, 0.105, 0.24), (0, 0.72, -0.26), stripe, 0.051)
    _box((1.27, 0.21, 0.57), (-0.04, 0.72, -0.87), sheet, 0.10, rot=(0, -0.075, 0))
    _box((2.2, 0.43, 0.14), (0, 0.277, 1.428), wood, 0.069)


@asset("toy_box", "indoor")
def toy_box():
    box_color = mat("ToyChest", "fabric_mustard")
    trim = mat("ChestTrim", "wood_light")
    lid = mat("PaintedLid", "fabric_teal")
    clasp = mat("Catch", "fabric_coral")
    _box((1.11, 0.13, 0.70), (0, 0.065, 0), trim)
    _box((1.17, 0.61, 0.76), (0, 0.40, 0), box_color, 0.095)
    _box((1.23, 0.15, 0.82), (0, 0.721, 0), lid, 0.07)
    _box((0.21, 0.20, 0.09), (0, 0.663, 0.397), clasp, 0.043)
    for x in (-0.39, 0.39):
        _box((0.091, 0.055, 0.69), (x, 0.783, 0), trim, 0.026)


@asset("blocks", "indoor")
def play_blocks():
    red = mat("RedBlock", "block_red")
    gold = mat("YellowBlock", "block_yellow")
    blue = mat("BlueBlock", "block_blue")
    green = mat("GreenPips", "block_green")
    for x, y, z, a, m in ((-0.205, 0.204, -0.02, -0.06, red), (0.207, 0.205, 0.025, 0.09, blue),
                          (-0.075, 0.607, 0, 0.19, gold)):
        _box((0.405, 0.41, 0.405), (x, y, z), m, 0.065, rot=(0, a, 0))
    cylinder(0.092, 0.035, (-0.075, 0.817, 0), segments=12, bevel=0.014, material=green)
    cylinder(0.081, 0.035, (0.225, 0.214, 0.232), axis="z", segments=12, bevel=0.015, material=gold)


def _toy_block(color, label, top_pips=False):
    """One loose cube of the tower; physics treats it as a 0.405 cube whose pivot is its floor center."""
    body = mat(f"{label}Block", color)
    trim = mat(f"{label}Sticker", "rug_cream" if color != "block_yellow" else "block_red")
    _box((0.405, 0.405, 0.405), (0, 0.2025, 0), body, 0.065)
    for s in (-1, 1):
        cylinder(0.081, 0.03, (0, 0.2025, s * 0.2025), axis="z", segments=12, bevel=0.012, material=trim)
    if top_pips:
        cylinder(0.092, 0.035, (0, 0.4225, 0), segments=12, bevel=0.014, material=trim)


@asset("block_red", "indoor")
def block_red():
    _toy_block("block_red", "Red")


@asset("block_blue", "indoor")
def block_blue():
    _toy_block("block_blue", "Blue")


@asset("block_yellow", "indoor")
def block_yellow():
    _toy_block("block_yellow", "Yellow")


@asset("block_green", "indoor")
def block_green():
    _toy_block("block_green", "Green", top_pips=True)


@asset("toy_ball", "indoor", colliders=[circle(0, 0, 0.285)])
def stripe_ball():
    blue = mat("BlueRubber", "block_blue")
    red = mat("RedRubber", "block_red")
    cream = mat("CreamRubber", "rug_cream")
    # One continuous sphere; colored panels meet at latitude rings, with no overlapping shells.
    r = 0.285
    angles = [a * pi / 180 for a in (-90, -72, -58, -43, -30, -15, 0, 15, 30, 43, 58, 72, 90)]
    tilt = 0.60
    ball = lathe([(r * cos(a), r * sin(a)) for a in angles], segments=18,
                 at=(0, r, 0), rot=(0, 0, -tilt), material=blue)
    ball.data.materials.append(cream)
    ball.data.materials.append(red)
    for face in ball.data.polygons:
        x, y, _ = to_game(face.center)
        latitude = abs(x * sin(tilt) + y * cos(tilt)) / r
        face.material_index = 0 if latitude < 0.50 else 1 if latitude < 0.68 else 2


@asset("teddy", "indoor")
def teddy():
    plush = mat("BiscuitPlush", "teddy", rough=0.8)
    fleece = mat("CreamPlush", "rug_cream", rough=0.8)
    buttons = mat("Embroidery", "ink", rough=0.78)
    ribbon = mat("Ribbon", "fabric_coral")
    sphere(0.29, (0, 0.333, -0.01), scale=(1, 1.10, 0.79), segments=12, material=plush)
    sphere(0.27, (0, 0.704, 0), scale=(1.03, 0.98, 0.88), segments=12, material=plush)
    for s in (-1, 1):
        sphere(0.119, (s * 0.218, 0.884, -0.008), segments=10, material=plush)
        sphere(0.070, (s * 0.22, 0.90, 0.078), scale=(1, 1, 0.46), segments=8, material=fleece)
        sphere(0.126, (s * 0.285, 0.394, 0.021), scale=(0.85, 1.21, 0.90),
               rot=(0, 0, s * 0.27), segments=10, material=plush)
        sphere(0.153, (s * 0.200, 0.136, 0.123), scale=(1, 0.9, 1.13), segments=10, material=plush)
        sphere(0.039, (s * 0.103, 0.795, 0.201), segments=8, material=buttons)
    sphere(0.136, (0, 0.679, 0.191), scale=(1, 0.79, 0.75), segments=10, material=fleece)
    sphere(0.057, (0, 0.715, 0.272), scale=(1, 0.72, 0.63), segments=8, material=buttons)
    _box((0.33, 0.082, 0.11), (0, 0.527, 0.139), ribbon, 0.04, rot=(0, 0, 0.08))


@asset("toy_car", "indoor")
def toy_car():
    body = mat("CherryPaint", "block_red")
    windows = mat("WindowBlue", "fridge_blue")
    tire = mat("SoftTires", "charcoal")
    hub = mat("SunnyHubs", "fabric_mustard")
    _box((0.78, 0.24, 0.38), (0, 0.205, 0), body, 0.09)
    _box((0.42, 0.22, 0.31), (-0.062, 0.371, 0), windows, 0.094)
    _box((0.29, 0.075, 0.30), (-0.073, 0.47, 0), body, 0.036)
    for x in (-0.215, 0.215):
        for s in (-1, 1):
            cylinder(0.131, 0.096, (x, 0.131, s * 0.188), axis="z", segments=12, bevel=0.031, material=tire)
            cylinder(0.064, 0.036, (x, 0.131, s * 0.236), axis="z", segments=12, bevel=0.013, material=hub)


@asset("doorway", "indoor", colliders=[box(-1.88, 0, 0.12, 0.155), box(1.88, 0, 0.12, 0.155)])
def cutaway_doorway():
    binding = mat("Doorframe", "wood_light")
    band = mat("PegBand", "fabric_teal")
    sill = mat("Threshold", "#EAD0A8")
    # Only the two jambs collide. The cutaway has no lintel to hide the child or the robot.
    _box((3.86, 0.033, 0.26), (0, 0.0165, 0), sill, 0.016)
    for x in (-1.88, 1.88):
        _box((0.23, 0.71, 0.30), (x, 0.355, 0), binding, 0.065)
        _box((0.24, 0.11, 0.31), (x, 0.57, 0), band, 0.051)
