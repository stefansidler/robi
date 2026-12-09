"""Two siblings: a rolled-edge sweeping puck and a toy mower with chunky, independently spinning tires."""

import math

from lib import asset, cylinder, deg, dome, extrude, join, lathe, mat, mesh, rounded_box, sphere, torus


def plastics(paint):
    return (
        mat("BodyPaint", paint),
        mat("Porcelain", "warm_white", rough=.58),
        mat("Rubber", "ink", rough=.72),
        mat("LedMat", "led_green", emissive=True, strength=1.05),
    )


def lens_patch(radius, spread, center, tilt, **kw):
    """Concentric spherical patch; unlike a flat pupil it can retract under the rotating lid."""
    profile = [(radius * math.sin(deg(a)), radius * math.cos(deg(a))) for a in (spread, spread / 2, 0)]
    return lathe(profile, center, segments=16, rot=tilt, **kw)


def sleep_line(radius, center, tilt, lid, side, ink):
    """An embossed crescent on the lid's hidden side: a gently closed eye rather than a blank ball."""
    vertices, faces = [], []
    for i in range(9):
        u = (i - 4) / 4
        x = radius * .72 * u
        z = radius * (.22 - .28 * u * u)
        half = radius * (.077 - .051 * u * u)
        for offset, raised in ((-half, .003), (half, .003), (half, -.006), (-half, -.006)):
            depth = z + offset
            vertices.append((x, math.sqrt(radius ** 2 - x ** 2 - depth ** 2) + raised, depth))
        if i:
            for j in range(4):
                k = (j + 1) % 4
                faces.append((4 * i - 4 + j, 4 * i + j, 4 * i + k, 4 * i - 4 + k))
    faces.extend([(0, 1, 2, 3), (35, 34, 33, 32)])
    mesh(vertices, faces, center, rot=(tilt, 0, 0), material=ink, parent=lid, name=f"SleepLine_{side}")


def eyes(y, z, r, gap, paint, ivory, ink):
    pitch = deg(40)
    for side, sign in (("L", -1), ("R", 1)):
        center = (sign * gap, y, z)
        sphere(r, center, segments=20, material=ivory, name=f"Eye_{side}")
        pupil = lens_patch(r * 1.025, 34, center, (pitch, 0, 0), material=ink,
                           name=f"Pupil_{side}", extras={"lookRange": .007})
        lens_patch(r * 1.039, 10, center, (pitch - deg(13), 0, deg(10)), material=ivory,
                   name=f"Catchlight_{side}", parent=pupil)
        # Open hemisphere points back/down; +X through pi brings it toward the camera.
        lid = dome(r * 1.115, center, segments=20, rot=(pitch - math.pi, 0, 0), material=paint,
                   name=f"Lid_{side}", extras={"closedRotX": math.pi})
        sleep_line(r * 1.115, center, pitch - math.pi, lid, side, ink)


def brush(side, sign, ivory, ink):
    x, y, z = sign * .363, .026, .295
    parts = [cylinder(.056, .044, (x, y, z), segments=12, material=ivory)]
    blade = [(-.023, .017), (.014, .012), (.022, .078), (.061, .147),
             (.062, .169), (.043, .179), (.015, .162), (-.019, .089)]
    for i in range(5):
        a = (i * math.tau / 5 + .21) * sign
        parts.append(extrude([(sign * u, v) for u, v in blade], .024, at=(x, y, z),
                             rot=(0, a, 0), bevel=.008, segments=1, material=ink))
    join(f"Brush_{side}", parts, pivot=(x, y, z))


@asset("robot_vacuum", "robot", tags=["hero"])
def vacuum():
    paint, ivory, ink, light = plastics("sky_blue")
    lathe([(.34, 0), (.41, .025), (.44, .073), (.42, .116)], segments=32, material=ink,
          name="Undercarriage")
    lathe([(.40, .045), (.463, .072), (.485, .112), (.488, .185), (.478, .22),
           (.449, .248), (.37, .268), (.20, .281), (0, .281)], segments=40, material=paint,
          name="Body")
    lathe([(.474, .098), (.493, .11), (.50, .127), (.498, .151), (.486, .165), (.474, .167)],
          segments=40, material=ivory, name="Bumper")
    for side, sign in (("L", -1), ("R", 1)):
        brush(side, sign, ivory, ink)
        for i in range(2):
            rounded_box((.025, .014, .095), (sign * (.238 + i * .048), .276 - i * .003, -.139),
                        rot=(deg(-3), -sign * deg(20), -sign * deg(4)), bevel=.007, segments=1,
                        material=ink, name=f"Vent_{side}{i + 1}")

    sphere(1, (0, .255, .222), segments=20, scale=(.284, .067, .163),
           rot=(deg(-13), 0, 0), material=ink, name="VisorGasket")
    eyes(.298, .235, .107, .119, paint, ivory, ink)

    scanner = (0, .294, -.166)
    join("Turret", [
        cylinder(.138, .076, scanner, segments=24, bevel=.016, material=ink),
        cylinder(.124, .041, (0, .335, -.166), segments=24, bevel=.012, material=ivory),
        rounded_box((.055, .018, .072), (.048, .353, -.17), bevel=.009, material=paint),
    ], pivot=scanner)
    torus(.144, .018, (0, .282, -.166), major_segments=32, minor_segments=6,
          material=light, name="Led")


def coachwork(profile, material, name):
    """Press a revolved shell into a rounded rectangular footprint with a narrow, tapered nose."""
    shell = lathe([(1, h) for _, h, _, _ in profile], segments=32, material=material, name=name)
    # Lathe rings are circles in Blender XY. Moving existing vertices keeps a continuous shoulder
    # and smooth normals across the crown, unlike stacking bevelled boxes.
    for v in shell.data.vertices:
        width, _, length, shift = min(profile, key=lambda p: abs(p[1] - v.co.z))
        ux, uz = v.co.x, -v.co.y
        sx = math.copysign(abs(ux) ** .68, ux)
        sz = math.copysign(abs(uz) ** .68, uz)
        v.co.x = sx * width * (1 - .09 * max(0, sz))
        v.co.y = -(sz * length + shift)
    shell.data.update()


def wheel(name, sign, z, r, paint, ivory, ink):
    x, y, width = sign * .419, r, .143
    center = (x, y, z)
    tire = lathe([(r * .80, -width / 2), (r * .95, -.062), (r, -.040), (r, .040),
                  (r * .95, .062), (r * .80, width / 2)], center, segments=20, axis="x", material=ink)
    parts = [tire]
    tread = [(-.048, -.01), (-.035, -.019), (.035, -.019), (.048, -.01),
             (.048, .01), (.035, .019), (-.035, .019), (-.048, .01)]
    for i in range(7):
        a = i * math.tau / 7
        pos = (x, y + (r - .002) * math.cos(a), z + (r - .002) * math.sin(a))
        parts.append(extrude(tread, .014, at=pos, rot=(a, deg(13) * sign, 0), material=ink))
    outer = x + sign * width / 2
    parts.extend((
        lathe([(r * .54, -.013), (r * .63, -.003), (r * .63, .004), (r * .54, .013)],
              (outer, y, z), axis="x", segments=16, material=ivory),
        cylinder(r * .32, .024, (outer + sign * .014, y, z), axis="x", segments=16, material=paint),
    ))
    # A single impressed index makes the hub's rotation visible from a distance.
    parts.append(sphere(.023, (outer + sign * .014, y + r * .46, z),
                        scale=(.33, .85, .85), segments=8, material=ink))
    join(name, parts, pivot=center)


@asset("robot_mower", "robot", tags=["hero"])
def mower():
    paint, ivory, ink, light = plastics("fresh_green")
    coachwork([(.312, .08, .433, 0), (.409, .103, .541, 0), (.426, .139, .559, 0),
               (.409, .16, .546, 0)], ink, "CuttingDeck")
    coachwork([(.399, .133, .532, 0), (.426, .151, .554, 0), (.424, .178, .553, 0),
               (.402, .194, .539, 0)], ivory, "DeckBumper")
    coachwork([(.394, .17, .532, 0), (.415, .213, .539, 0), (.402, .266, .529, -.005),
               (.367, .313, .485, -.014), (.31, .346, .425, -.022),
               (.185, .36, .299, -.03)], paint, "Body")
    for side, sign in (("L", -1), ("R", 1)):
        wheel("Wheel_F" + side, sign, .333, .144, paint, ivory, ink)
        wheel("Wheel_R" + side, sign, -.318, .172, paint, ivory, ink)

    sphere(1, (0, .318, .269), segments=20, scale=(.297, .073, .173),
           rot=(deg(-14), 0, 0), material=ink, name="VisorGasket")
    eyes(.365, .288, .115, .127, paint, ivory, ink)
    for i, z in enumerate((-.024, -.093, -.162)):
        rounded_box((.205 - .022 * i, .027, .027), (0, .358, z),
                    bevel=.012, segments=1, material=ink, name=f"CoolingSlot_{i + 1}")
    cylinder(.074, .076, (0, .375, -.316), r2=.055, segments=16, bevel=.014,
             material=ink, name="SignalSocket")
    cylinder(.04, .109, (0, .447, -.316), r2=.032, segments=14, material=ivory,
             name="Antenna")
    sphere(.055, (0, .503, -.316), segments=14, material=light, name="Led")
