"""Toy garden scenery. All dimensions and placements are in game axes, with +Z facing the child."""

import math

from lib.materials import mat
from lib.registry import asset, box, circle
from lib.shapes import capsule, cylinder, dome, extrude, lathe, rounded_box, sphere, torus


def oval(at, radii, material, segments=12, rot=(0, 0, 0)):
    return sphere(1, at, scale=radii, segments=segments, rot=rot, material=material)


def rail(a, b, r, material, segments=10):
    """A round-ended rail whose end *centers* are a and b."""
    dx, dy, dz = (q - p for p, q in zip(a, b))
    length = math.hypot(dx, dy, dz)
    rot = (math.atan2(dz, dy), 0, -math.asin(dx / length))
    mid = tuple((p + q) / 2 for p, q in zip(a, b))
    return capsule(r, length + 2 * r, mid, rot=rot, segments=segments, material=material)


@asset("apple_tree", "garden", [circle(0, 0, 0.34)], tags=["tall"])
def apple_tree():
    bark = mat("Bark", "bark")
    leaves = mat("OrchardLeaf", "leaf")
    bright = mat("YoungLeaf", "leaf_light")
    apple = mat("AppleSkin", "play_red")
    cylinder(0.33, 1.48, (0, 0.74, 0), r2=0.24, bevel=0.075, segments=14, material=bark)
    rail((0, 0.92, 0), (-0.48, 1.57, 0.06), 0.14, bark)
    oval((-0.49, 1.90, 0.07), (0.77, 0.74, 0.84), leaves, 16)
    oval((0.40, 2.02, 0.03), (0.88, 0.80, 0.92), leaves, 16)
    oval((-0.02, 2.40, -0.15), (0.83, 0.67, 0.84), bright, 16)
    for x, y, z in [(-0.74, 2.13, 0.72), (0.46, 2.43, 0.79), (0.52, 2.82, -0.22)]:
        oval((x, y, z), (0.16, 0.18, 0.16), apple)


@asset("toy_pine", "garden", [circle(0, 0, 0.28)], tags=["tall"])
def toy_pine():
    bark = mat("Bark", "bark")
    pine = mat("PineNeedles", "leaf_dark")
    sprout = mat("FreshNeedles", "leaf")
    cylinder(0.27, 0.83, (0, 0.415, 0), bevel=0.07, segments=12, material=bark)
    lathe([(0, 0.67), (0.86, 0.67), (1.00, 0.76), (0.99, 0.89), (0.41, 1.81), (0, 1.81)],
          segments=18, round=0.085, material=pine)
    lathe([(0, 1.35), (0.69, 1.35), (0.77, 1.47), (0.30, 2.35), (0.12, 2.56), (0, 2.59)],
          segments=18, round=0.09, material=sprout)


@asset("garden_bush", "garden", [circle(0, 0, 0.57)])
def bush():
    dark = mat("Shrub", "leaf")
    fresh = mat("LeafTips", "leaf_light")
    dome(1, scale=(0.69, 0.63, 0.58), segments=16, material=dark)
    oval((-0.25, 0.49, 0.07), (0.36, 0.32, 0.35), fresh)
    oval((0.23, 0.46, -0.10), (0.41, 0.37, 0.36), dark)


@asset("garden_hedge", "garden", [box(0, 0, 1.44, 0.4)])
def hedge():
    wood = mat("Bark", "bark")
    dark = mat("Boxwood", "leaf_dark")
    light = mat("ClippedLeaves", "leaf")
    for x in (-1.0, 1.0):
        cylinder(0.13, 0.47, (x, 0.235, 0), bevel=0.04, segments=10, material=wood)
    rounded_box((2.96, 0.81, 0.82), (0, 0.66, 0), bevel=0.33, segments=3, material=dark)
    for x, h in [(-0.92, 0.98), (-0.07, 1.03), (0.83, 1.0)]:
        oval((x, h, 0), (0.64, 0.18, 0.35), light)


@asset("garden_fence", "garden")
def fence():
    ivory = mat("Pickets", "warm_white")
    rail_color = mat("FenceRail", "wood_light")
    for y in (0.27, 0.59):
        rounded_box((2, 0.13, 0.10), (0, y, -0.043), material=rail_color)
    picket = [(-0.1, 0), (-0.1, 0.70), (-0.065, 0.81), (0, 0.87),
              (0.065, 0.81), (0.1, 0.70), (0.1, 0)]
    for x in (-0.8, -0.4, 0, 0.4, 0.8):
        extrude(picket, 0.105, plane="xy", at=(x, 0, 0.049), bevel=0.034, material=ivory)


def flower_bed(petal_color, centre_color, petal_count):
    rim = mat("Terracotta", "wood_dark")
    leaf = mat("Foliage", "leaf_dark")
    petals = mat("Petals", petal_color)
    pollen = mat("Pollen", centre_color)
    rounded_box((2.45, 0.21, 1.38), (0, 0.105, 0), bevel=0.10, material=rim)
    rounded_box((2.28, 0.18, 1.20), (0, 0.205, 0), bevel=0.088, material=leaf)
    for x, z, y, turn in [(-0.73, 0.13, 0.43, -0.23), (0, -0.20, 0.52, 0.17), (0.72, 0.11, 0.45, 0.55)]:
        cylinder(0.07, y - 0.25, (x, (y + 0.25) / 2, z), segments=8, material=leaf)
        oval((x + 0.21, 0.308, z - 0.18), (0.21, 0.070, 0.104), leaf, 9, (0, 0.83, 0.10))
        for i in range(petal_count):
            t = turn + i * math.tau / petal_count
            oval((x + 0.215 * math.cos(t), y, z + 0.215 * math.sin(t)), (0.184, 0.082, 0.126),
                 petals, 9, (0, -t, 0))
        dome(1, at=(x, y + 0.040, z), scale=(0.145, 0.113, 0.145), segments=12, material=pollen)


@asset("flower_bed_pink", "garden")
def pink_flowers():
    flower_bed("flower_pink", "flower_yellow", 6)


@asset("flower_bed_yellow", "garden")
def yellow_flowers():
    flower_bed("flower_yellow", "wood_dark", 7)


@asset("flower_bed_purple", "garden")
def purple_flowers():
    flower_bed("flower_purple", "warm_white", 6)


@asset("stepping_stone", "garden", [], tags=["drive_over"])
def stepping_stone():
    stone = mat("PathStone", "stone")
    outline = [(-0.35, -0.17), (-0.15, -0.30), (0.13, -0.28), (0.34, -0.14),
               (0.36, 0.11), (0.19, 0.27), (-0.12, 0.30), (-0.33, 0.17)]
    extrude(outline, 0.075, at=(0, 0.0375, 0), bevel=0.032, material=stone)


@asset("garden_bench", "garden")
def bench():
    frame = mat("BenchFrame", "teal")
    slats = mat("BenchSlats", "wood_light")
    for x in (-0.67, 0.67):
        rounded_box((0.15, 0.46, 0.49), (x, 0.23, 0), bevel=0.066, material=frame)
        rail((x, 0.28, -0.18), (x, 0.84, -0.33), 0.067, frame)
    for z in (-0.18, 0.03, 0.24):
        rounded_box((1.84, 0.13, 0.19), (0, 0.47, z), bevel=0.052, material=slats)
    rounded_box((1.84, 0.30, 0.12), (0, 0.79, -0.29), rot=(-0.19, 0, 0),
                bevel=0.056, material=slats)


@asset("mailbox", "garden", [circle(0, 0, 0.17)])
def mailbox():
    post = mat("MailboxPost", "wood_light")
    blue = mat("MailboxEnamel", "play_blue")
    trim = mat("LetterDoor", "warm_white")
    flag = mat("MailFlag", "play_red")
    rounded_box((0.26, 0.97, 0.25), (0, 0.485, 0), bevel=0.075, material=post)
    profile = [(-0.31, -0.21), (0.31, -0.21), (0.31, 0.035)]
    for k in range(1, 11):
        t = math.pi * k / 10
        profile.append((0.31 * math.cos(t), 0.035 + 0.28 * math.sin(t)))
    extrude(profile, 0.76, plane="xy", at=(0, 1.05, 0), bevel=0.042, material=blue)
    extrude(profile, 0.063, plane="xy", at=(0, 1.05, 0.389), scale=(0.89, 0.89, 1),
            bevel=0.032, material=trim)
    rounded_box((0.23, 0.07, 0.066), (0, 1.20, 0.43), bevel=0.032, material=blue)
    rounded_box((0.072, 0.39, 0.08), (0.327, 1.25, 0.06), material=flag)
    rounded_box((0.075, 0.17, 0.24), (0.327, 1.40, 0.14), material=flag)


@asset("garden_gnome", "garden", [circle(0, 0, 0.25)])
def gnome():
    coat = mat("GnomeCoat", "teal")
    hat = mat("Cap", "play_red")
    skin = mat("Peach", "#F2BE91")
    beard = mat("Wool", "warm_white")
    for x in (-0.13, 0.13):
        oval((x, 0.087, 0.055), (0.125, 0.087, 0.16), coat)
    oval((0, 0.27, 0), (0.25, 0.26, 0.20), coat)
    oval((0, 0.54, 0), (0.22, 0.19, 0.19), skin)
    oval((0, 0.44, 0.123), (0.20, 0.21, 0.12), beard)
    for x in (-0.09, 0.09):
        oval((x, 0.59, 0.159), (0.029, 0.039, 0.025), coat, 8)
    oval((0, 0.54, 0.205), (0.09, 0.074, 0.079), skin, 10)
    lathe([(0, 0.60), (0.24, 0.60), (0.265, 0.66), (0.22, 0.72), (0.13, 0.91),
           (0.075, 1.01), (0, 1.04)], segments=16, round=0.036, rot=(0, 0, 0.055), material=hat)


@asset("butterfly", "garden", [], tags=["floating"], origin="keep")
def butterfly():
    body = mat("ButterflyBody", "wood_dark")
    tips = mat("WingTips", "flower_pink")
    forewings = mat("Forewings", "orange")
    spots = mat("WingSpots", "sunny_yellow")
    oval((0, 1.03, 0), (0.058, 0.060, 0.22), body, 10)
    for side in (-1, 1):
        rot = (0, 0.13 * side, 0.38 * side)
        oval((0.16 * side, 1.09, 0.08), (0.22, 0.058, 0.17), forewings, rot=rot)
        oval((0.14 * side, 1.08, -0.13), (0.16, 0.057, 0.15), tips, rot=rot)
        oval((0.23 * side, 1.16, 0.10), (0.070, 0.026, 0.068), spots, 10, rot=rot)


POND_LOBES = [(-0.85, 0.13, 1.13), (0, -0.10, 1.34), (0.90, -0.17, 1.12)]


@asset("lily_pond", "garden", [circle(*lobe) for lobe in POND_LOBES])
def pond():
    bank = mat("PebbleBank", "stone")
    water = mat("PondWater", "water")
    ripple = mat("Glints", "#AFE7F0")
    leaf = mat("LilyPads", "leaf")
    # Trace the outside of the same three intersecting discs used by collision.
    outline = []
    for k in range(36):
        t = math.tau * k / 36
        cx, cz = math.cos(t), math.sin(t)
        ds = []
        for x, z, r in POND_LOBES:
            p = x * cx + z * cz
            ds.append(p + math.sqrt(p * p + r * r - x * x - z * z))
        d = max(ds)
        outline.append((d * cx, d * cz))
    extrude(outline, 0.115, at=(0, 0.0575, 0), bevel=0.049, material=bank)
    extrude(outline, 0.065, at=(0, 0.1075, 0), scale=(0.94, 1, 0.92), bevel=0.028, segments=1, material=water)
    pad = [(0.036, 0)] + [(0.27 * math.cos(0.35 + k * 5.57 / 16),
                             0.23 * math.sin(0.35 + k * 5.57 / 16)) for k in range(17)]
    for x, z, s, turn in [(-1.16, -0.04, 1, 0.30), (-0.77, -0.37, 0.68, -1.00), (1.19, 0.10, 0.85, 2.07)]:
        extrude(pad, 0.057, at=(x, 0.160, z), rot=(0, turn, 0), scale=(s, 1, s),
                bevel=0.023, segments=1, material=leaf)
    for x, z, s in [(-0.87, 0.67, 1), (0.36, -0.51, 0.68), (0.88, 0.47, 0.85)]:
        glint = [(s * u, v) for u, v in [(-0.30, -0.045), (-0.12, 0.013), (0.10, 0.015),
                 (0.30, -0.040), (0.19, 0.037), (0, 0.070), (-0.20, 0.034)]]
        extrude(glint, 0.035, at=(x, 0.150, z), bevel=0.015, material=ripple)


@asset("pond_duck", "garden", [], tags=["pond_decor"])
def duck():
    feathers = mat("DuckDown", "flower_yellow")
    wing = mat("CreamWing", "#FFF0AD")
    bill = mat("DuckBill", "orange")
    eye = mat("DuckEyes", "pupil")
    oval((0, 0.20, -0.045), (0.22, 0.20, 0.32), feathers, 14)
    oval((0, 0.415, 0.13), (0.175, 0.177, 0.16), feathers, 14)
    oval((0, 0.382, 0.282), (0.125, 0.067, 0.139), bill)
    oval((0, 0.238, -0.29), (0.105, 0.11, 0.15), wing, 10, (-0.36, 0, 0))
    for side in (-1, 1):
        oval((side * 0.174, 0.255, -0.065), (0.061, 0.093, 0.192), wing, 10)
        oval((side * 0.125, 0.451, 0.225), (0.034, 0.039, 0.032), eye, 10)


@asset("pond_bridge", "garden")
def bridge():
    wood = mat("BridgeDeck", "wood_light")
    side = mat("BridgeFrame", "wood_dark")
    cap = mat("PostCaps", "warm_white")
    # The deck rises gently, with rounded wooden rails echoing the arch.
    for z in (-0.31, 0.31):
        for x in (-1.05, 1.05):
            rounded_box((0.14, 0.56, 0.14), (x, 0.28, z), bevel=0.045, material=side)
            dome(1, at=(x, 0.55, z), scale=(0.105, 0.09, 0.105), segments=10, material=cap)
        xs = [-1.05, -0.72, -0.36, 0, 0.36, 0.72, 1.05]
        arc = [(x, 0.76 - 0.18 * x * x) for x in xs]
        profile = arc + [(x, y - 0.095) for x, y in reversed(arc)]
        extrude(profile, 0.098, plane="xy", at=(0, 0, z), bevel=0.036, material=side)
        cylinder(0.062, 0.43, (0, 0.49, z), segments=10, material=side)
    for i in range(-3, 4):
        x = i * 0.325
        rounded_box((0.32, 0.14, 0.70), (x, 0.28 - 0.16 * x * x, 0),
                    rot=(0, 0, -math.atan(0.32 * x)), bevel=0.048, material=wood)


@asset("river_rocks", "garden", [circle(-0.21, 0.015, 0.32), circle(0.25, -0.04, 0.24)])
def rocks():
    stone = mat("RiverStone", "stone")
    light = mat("Sunstone", "#D1C9B7")
    dome(1, at=(-0.20, 0, 0.02), scale=(0.35, 0.36, 0.32), segments=10, material=stone)
    dome(1, at=(0.24, 0, -0.06), scale=(0.27, 0.22, 0.24), segments=10, material=light)
    dome(1, at=(0.14, 0, 0.18), scale=(0.15, 0.14, 0.13), segments=10, material=stone)


@asset("toy_hedgehog", "garden", [circle(0, -0.045, 0.30)])
def hedgehog():
    shell = mat("ChestnutSpines", "#996A48")
    quill = mat("QuillTips", "wood")
    cream = mat("HedgehogFur", "wood_light")
    eye = mat("HedgehogEyes", "ink")
    oval((0, 0.27, -0.06), (0.34, 0.27, 0.43), shell, 16)
    # Soft almond-shaped scales overlap like the quills on a wooden hedgehog toy.
    for z, xs in [(-0.31, (-0.12, 0.12)), (-0.13, (-0.24, 0, 0.24)), (0.06, (-0.14, 0.14))]:
        for x in xs:
            y = 0.27 + 0.27 * math.sqrt(1 - (x / 0.34)**2 - ((z + 0.06) / 0.43)**2)
            lathe([(0, -0.16), (0.032, -0.14), (0.072, -0.044), (0.073, 0.026), (0.052, 0.066), (0, 0.08)],
                  at=(x, y - 0.008, z), axis="z", segments=8,
                  scale=(1, 0.80, 1), rot=(0.48 * (z + 0.06), x * 1.5, -x * 1.4), material=quill)
    oval((0, 0.23, 0.24), (0.24, 0.195, 0.246), cream, 14)
    oval((0, 0.225, 0.42), (0.128, 0.104, 0.14), cream, 12)
    for sign in (-1, 1):
        oval((sign * 0.169, 0.351, 0.213), (0.077, 0.104, 0.065), cream, 10)
        oval((sign * 0.139, 0.314, 0.423), (0.038, 0.043, 0.034), eye, 10)
    oval((0, 0.242, 0.540), (0.065, 0.055, 0.061), eye)


@asset("sandbox", "garden")
def sandbox():
    wood = mat("SandpitFrame", "wood")
    sand = mat("PlaySand", "sand")
    red = mat("Bucket", "play_red")
    blue = mat("CornerSeats", "play_blue")
    rounded_box((2.40, 0.23, 2.40), (0, 0.115, 0), bevel=0.105, material=wood)
    rounded_box((2.12, 0.13, 2.12), (0, 0.208, 0), bevel=0.061, material=sand)
    for sign in (-1, 1):
        xy = [(sign * x, sign * z) for x, z in [(0.56, 1.13), (1.13, 0.56), (1.13, 1.13)]]
        extrude(xy, 0.115, at=(0, 0.287, 0), bevel=0.049, material=blue)
    for x, z, r, h in [(-0.3, -0.16, 0.24, 0.22), (0.05, -0.34, 0.18, 0.30)]:
        cylinder(r, h, (x, 0.266 + h / 2, z), r2=0.76 * r, bevel=0.039, segments=14, material=sand)
    cylinder(0.155, 0.26, (0.49, 0.401, 0.33), r2=0.20, bevel=0.033, segments=14, material=red)
    torus(0.15, 0.031, (0.49, 0.53, 0.33), axis="z", major_segments=14, minor_segments=6, material=blue)


@asset("park_slide", "garden")
def slide():
    red = mat("SlideRails", "play_red")
    yellow = mat("SlideChute", "play_yellow")
    blue = mat("SlideLadder", "play_blue")
    top = [(1.26, -0.83), (1.26, -0.51), (1.19, -0.32), (0.43, 0.47),
           (0.23, 0.72), (0.17, 0.90), (0.17, 1.02)]
    chute = top + [(y - 0.12, z) for y, z in reversed(top)]
    extrude(chute, 0.69, plane="yz", bevel=0.045, material=yellow)
    sides = [(y + (0.17 if z < 0.7 else 0.09), z) for y, z in top] + [
        (y - 0.075, z) for y, z in reversed(top)]
    for x in (-0.34, 0.34):
        extrude(sides, 0.10, plane="yz", at=(x, 0, 0), bevel=0.045, material=red)
        rail((x, 0.08, -1.10), (x, 1.49, -0.73), 0.079, blue)
        rail((x, 0.07, -0.32), (x, 1.18, -0.45), 0.068, blue)
    for h in (0.30, 0.60, 0.90, 1.18):
        z = -1.10 + (h - 0.08) * (0.37 / 1.41)
        rounded_box((0.67, 0.105, 0.17), (0, h, z), bevel=0.046, material=yellow)


@asset("park_swings", "garden")
def swings():
    gantry = mat("SwingFrame", "play_blue")
    beam = mat("SwingTop", "play_red")
    rope = mat("ToyRopes", "wood_light")
    seat = mat("SwingSeats", "play_yellow")
    for x in (-1.34, 1.34):
        for z in (-0.52, 0.52):
            rail((x, 0.092, z), (x, 1.75, 0), 0.09, gantry)
        rail((x, 0.60, -0.36), (x, 0.60, 0.36), 0.056, gantry, 8)
    capsule(0.11, 3.00, (0, 1.76, 0), axis="x", segments=12, material=beam)
    for x, z in [(-0.55, 0.15), (0.55, -0.12)]:
        for dx in (-0.245, 0.245):
            rail((x + dx, 0.46, z), (x + dx, 1.74, 0), 0.042, rope, 8)
        rounded_box((0.64, 0.145, 0.35), (x, 0.45, z), bevel=0.067, material=seat)


@asset("garden_ball", "garden", [circle(0, 0, 0.28)])
def ball():
    # A continuous globe with a tilted equatorial band: no overlapping shells or z-fighting seams.
    bands = [(-90, -20, "play_blue", "SeaBlue"), (-20, 20, "warm_white", "CreamStripe"),
             (20, 90, "coral", "Melon")]
    for a, b, color, name in bands:
        angles = [math.radians(a + (b - a) * k / 4) for k in range(5)]
        profile = [(0.28 * math.cos(t), 0.28 * math.sin(t)) for t in angles]
        lathe(profile, at=(0, 0.28, 0), segments=16, rot=(-0.75, 0, 0.32),
              caps=True, material=mat(name, color))
