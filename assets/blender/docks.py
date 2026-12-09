"""Drive-through geometry is never inferred from the station silhouette: only the three walls are solid."""

import math

from lib import asset, box, cylinder, deg, extrude, join, mat, park_spot, rounded_box, torus


def wall_specs(rail_x, back_z, back_depth, rail_depth, rail_z):
    half = .075
    return [box(0, back_z, rail_x + half, back_depth / 2),
            box(-rail_x, rail_z, half, rail_depth / 2), box(rail_x, rail_z, half, rail_depth / 2)]


VAC = wall_specs(.715, -.724, .18, 1.10, -.084)
GARAGE = wall_specs(.866, -.87, .20, 1.37, -.085)


def inset_plate(width, depth, h, radius, at, name, material):
    outline = []
    for sx, sz, start in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        for step in range(5):
            angle = deg(start + step * 22.5)
            outline.append((sx * (width / 2 - radius) + radius * math.cos(angle),
                            sz * (depth / 2 - radius) + radius * math.sin(angle)))
    return extrude(outline, h, at=at, bevel=h * .23, segments=1, material=material, name=name)


def station_parts(walls, depth, park_z, color, side_height):
    paint = mat("Enamel", color)
    ivory = mat("Porcelain", "warm_white")
    rubber = mat("BootRubber", "#435765", rough=.76)
    glow = mat("BeaconMat", "led_green", emissive=True, strength=1.05)
    back, left, _ = walls
    width = 2 * back["hw"]
    inset_plate(width + .04, depth, .026, .145, (0, .013, 0), "Pad", ivory)
    for wall, suffix in zip(walls[1:], ("L", "R")):
        x, z = wall["x"], wall["z"]
        rounded_box((wall["hw"] * 2, side_height, wall["hd"] * 2), (x, side_height / 2, z),
                    bevel=.065, segments=3, material=paint, name="Wall_" + suffix)
        rounded_box((.074, .018, .215), (x, side_height, z + wall["hd"] - .245),
                    bevel=.009, material=ivory, name="RailInlay_" + suffix)
    # Flat contrasting strips leading to the contacts, inset into the drive-over pad.
    for sign, suffix in ((-1, "L"), (1, "R")):
        inset_plate(.105, depth * .71, .012, .045, (sign * abs(left["x"]) * .49, .026, .077),
                    "Grip_" + suffix, rubber)
    at = (0, .033, depth / 2 - .18)
    extrude([(-.135, .028), (0, -.076), (.135, .028), (.104, .061), (0, -.013), (-.104, .061)],
            .012, at=at, bevel=.005, material=paint, name="ApproachArrow")
    park_spot(0, park_z, math.pi)
    return paint, ivory, rubber, glow


def contact_pair(z, ivory, rubber):
    rounded_box((.54, .165, .042), (0, .132, z), bevel=.02, material=rubber,
                name="ContactSocket")
    join("Contacts", [rounded_box((.10, .086, .038), (s * .157, .132, z + .024),
                                  bevel=.016, material=ivory) for s in (-1, 1)])


def bolt(at, size, material, tilt=0):
    outline = [(-.02, .14), (.092, .14), (.017, .024), (.10, .024), (-.078, -.15),
               (-.04, -.04), (-.115, -.04)]
    return extrude([(x * size, y * size) for x, y in outline], .025, plane="xy", at=at,
                   rot=(tilt, 0, 0), bevel=.008, material=material, name="ChargeGlyph")


@asset("station_vacuum", "station", colliders=VAC, tags=["charging"])
def charging_cradle():
    paint, ivory, rubber, glow = station_parts(VAC, 1.66, .036, "sky_blue", .145)
    b = VAC[0]
    z = b["z"]
    join("BackWall", [
        rounded_box((2 * b["hw"], .23, 2 * b["hd"]), (0, .115, z),
                    bevel=.065, segments=3, material=paint),
        rounded_box((.81, .649, .176), (0, .3245, z), bevel=.087, segments=4, material=paint),
    ])
    contact_pair(z + b["hd"], ivory, rubber)
    # The beacon tilts up towards the player, with a porcelain bolt inset like an enamel badge.
    tilt = deg(-19)
    center = (0, .435, z + .124)
    cylinder(.159, .065, center, axis="z", rot=(tilt, 0, 0), bevel=.02,
             segments=28, material=rubber, name="BadgeSocket")
    torus(.129, .023, (0, .449, z + .159), axis="z", rot=(tilt, 0, 0),
          major_segments=28, minor_segments=8, material=glow, name="Beacon")
    bolt((0, .451, z + .161), .61, ivory, tilt)


@asset("station_mower", "station", colliders=GARAGE, tags=["charging", "garage"])
def garden_garage():
    paint, ivory, rubber, glow = station_parts(GARAGE, 1.96, .047, "coral", .152)
    b = GARAGE[0]
    rounded_box((b["hw"] * 2, .60, b["hd"] * 2), (0, .30, b["z"]),
                bevel=.073, segments=3, material=ivory, name="BackWall")
    contact_pair(b["z"] + b["hd"], ivory, rubber)
    for side, s in (("L", -1), ("R", 1)):
        for place, z in (("Rear", -.82), ("Front", -.235)):
            rounded_box((.137, .70, .132), (s * .866, .402, z), bevel=.045,
                        material=ivory, name=f"{place}Pillar_{side}")

    # Short pitched canopy: the guided wheels and most of the parked robot remain visible from above.
    roof = [(-.944, .717), (0, .855), (.944, .717), (.932, .811), (0, .951), (-.932, .811)]
    extrude(roof, .81, plane="xy", at=(0, 0, -.565), bevel=.034, segments=3,
            material=paint, name="Canopy")
    for sign, side in ((-1, "L"), (1, "R")):
        rounded_box((.059, .027, .595), (sign * .591, .862, -.566), bevel=.013,
                    rot=(0, 0, -sign * deg(8.5)), material=paint, name="RoofRib_" + side)
    cylinder(.143, .075, (0, .953, -.556), bevel=.023, segments=24,
             material=rubber, name="LanternBase")
    torus(.106, .027, (0, .991, -.556), major_segments=28, minor_segments=8,
          material=glow, name="Beacon")
    cylinder(.074, .034, (0, .99, -.556), bevel=.014, segments=20,
             material=ivory, name="LanternCap")
    bolt((0, .431, b["z"] + b["hd"]), .78, paint)
