"""Geometry builders. Everything is authored in GAME axes (x right, y up, z toward the model's front) with bmesh;
the helpers convert to Blender axes internally, so authors never touch Blender's Y-forward convention.

Common keyword arguments of every builder (all optional):
    name          exact node name (e.g. "Eye_L"). None -> a clean auto name such as Box_1 (never ".001").
    at            (x, y, z) CENTER of the shape in model coordinates (y = floor height + h/2 for something that
                  stands on the floor). First positional-or-keyword argument after the size arguments.
    rot           (rx, ry, rz) three.js 'XYZ' Euler in radians (use deg()), applied about the shape center and
                  baked into the vertices (exported nodes never carry a rotation).
    scale         (sx, sy, sz) positive scale about the shape center, baked into the vertices.
    pivot         (x, y, z) absolute position of the node ORIGIN (rotation center for animated parts such as
                  Brush_L or Lid_L). Default = `at`. The geometry does not move; only the origin does.
    material      a material from mat(...). Every mesh needs one.
    parent        another object; the child keeps its world position (exported as a glTF child node).
    keep          True -> not merged by merge_static (keep it as its own node).
    extras        {"closedRotX": 3.1} -> Blender custom properties -> glTF extras -> three.js userData.
    smooth        True (default): smooth shading, edges sharper than `smooth_angle` stay crisp. False: flat.
    smooth_angle  degrees, default 50 (so a 2-segment bevel, whose facets meet at 45 deg, renders round).
"""

from __future__ import annotations

import math

import bmesh
import bpy
from mathutils import Matrix, Vector

from .axes import GAME_TO_BLENDER, euler_matrix, to_blender, vec
from .state import STATE, auto_name, require_building

DEFAULT_SMOOTH_ANGLE = 50.0


# --------------------------------------------------------------------------------------------------------------
# internals
# --------------------------------------------------------------------------------------------------------------


def _axis_matrix(axis: str) -> Matrix:
    """Rotation that maps the lathe axis (local +Y) onto the requested game axis."""
    if axis == "y":
        return Matrix.Identity(3)
    if axis == "x":
        return Matrix.Rotation(-math.pi / 2, 3, "Z")
    if axis == "z":
        return Matrix.Rotation(math.pi / 2, 3, "X")
    raise ValueError(f"axis must be 'x', 'y' or 'z', got {axis!r}")


def _orient(bm: bmesh.types.BMesh, axis: str) -> None:
    m = _axis_matrix(axis)
    if axis != "y":
        for v in bm.verts:
            v.co = m @ v.co


def _is_closed(bm) -> bool:
    return bool(bm.edges) and all(len(e.link_faces) == 2 for e in bm.edges)


def _shade(bm, smooth: bool, angle_deg: float) -> None:
    bm.normal_update()
    for f in bm.faces:
        f.smooth = bool(smooth)
    if smooth:
        limit = math.radians(angle_deg)
        for e in bm.edges:
            if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > limit:
                e.smooth = False


def _bevel(bm, offset: float, segments: int, min_angle_deg: float = 30.0) -> None:
    """Round every edge whose dihedral angle exceeds min_angle_deg (clamped so bevels never overlap)."""
    if offset <= 0:
        return
    bm.normal_update()
    limit = math.radians(min_angle_deg)
    edges = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > limit]
    if edges:
        bmesh.ops.bevel(
            bm,
            geom=edges,
            offset=offset,
            offset_type="OFFSET",
            segments=max(1, int(segments)),
            profile=0.5,
            affect="EDGES",
            clamp_overlap=True,
        )


def _link(me: bpy.types.Mesh, name: str, location_game, material) -> bpy.types.Object:
    if material is not None:
        me.materials.append(material)
    ob = bpy.data.objects.new(name, me)
    if ob.name != name:
        got = ob.name
        bpy.data.objects.remove(ob)
        bpy.data.meshes.remove(me)
        raise NameError(
            f"node name {name!r} is already used (Blender would rename it to {got!r}); every node name must be unique"
        )
    bpy.context.scene.collection.objects.link(ob)
    ob.location = to_blender(location_game)
    return ob


def _decorate(ob, parent, keep, extras) -> None:
    if parent is not None:
        from .parts import set_parent  # local import: parts imports nothing from here, avoids a cycle at import time

        set_parent(ob, parent)
    if extras:
        for k, v in extras.items():
            ob[k] = v
    if keep:
        STATE.keep.add(ob.name)


def _finish(
    bm,
    kind: str,
    at,
    *,
    name=None,
    pivot=None,
    rot=(0.0, 0.0, 0.0),
    scale=(1.0, 1.0, 1.0),
    material=None,
    parent=None,
    keep=False,
    extras=None,
    smooth=True,
    smooth_angle=DEFAULT_SMOOTH_ANGLE,
):
    """Turn a bmesh built around the local origin (game axes) into a scene object."""
    require_building(kind)
    if not all(s > 0 for s in scale):
        bm.free()
        raise ValueError(f"{kind}: scale must be positive on every axis, got {scale}")
    at_v = vec(at)
    pivot_v = vec(pivot) if pivot is not None else at_v
    rot_m = euler_matrix(rot)
    for v in bm.verts:
        p = Vector((v.co.x * scale[0], v.co.y * scale[1], v.co.z * scale[2]))
        v.co = GAME_TO_BLENDER @ (rot_m @ p + at_v - pivot_v)
    if _is_closed(bm):
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        # Blender's recalc can consistently wind a whole bevelled solid inward; a negative
        # signed volume then makes that piece disappear under glTF's back-face culling.
        bm.normal_update()
        if bm.calc_volume(signed=True) < 0:
            bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    _shade(bm, smooth, smooth_angle)
    obj_name = name or auto_name(kind)
    me = bpy.data.meshes.new(obj_name)
    bm.to_mesh(me)
    bm.free()
    ob = _link(me, obj_name, pivot_v, material)
    _decorate(ob, parent, keep, extras)
    return ob


# --------------------------------------------------------------------------------------------------------------
# lathe (surface of revolution about local +Y) and everything round built on it
# --------------------------------------------------------------------------------------------------------------


def _fillet(points: list[Vector], radius: float, chords: int, loop: bool) -> list[Vector]:
    """Round the corners of a 2D polyline with arcs of `radius` (each arc made of `chords` straight chords)."""
    n = len(points)
    out: list[Vector] = []
    for i, p1 in enumerate(points):
        if not loop and (i == 0 or i == n - 1):
            out.append(p1.copy())
            continue
        p0, p2 = points[i - 1], points[(i + 1) % n]
        u1, u2 = p0 - p1, p2 - p1
        l1, l2 = u1.length, u2.length
        if l1 < 1e-9 or l2 < 1e-9:
            out.append(p1.copy())
            continue
        u1 /= l1
        u2 /= l2
        ang = math.acos(max(-1.0, min(1.0, u1.dot(u2))))  # interior angle at the corner
        if ang > math.pi - 0.25 or ang < 1e-3:  # almost straight: nothing to round
            out.append(p1.copy())
            continue
        half = ang / 2.0
        t = min(radius / math.tan(half), 0.5 * min(l1, l2))  # tangent length, never eats more than half a segment
        r_eff = t * math.tan(half)
        a, b = p1 + u1 * t, p1 + u2 * t
        center = p1 + (u1 + u2).normalized() * (r_eff / math.sin(half))
        a0 = math.atan2(a.y - center.y, a.x - center.x)
        d = math.atan2(b.y - center.y, b.x - center.x) - a0
        while d > math.pi:
            d -= 2 * math.pi
        while d < -math.pi:
            d += 2 * math.pi
        for s in range(chords + 1):
            ang_s = a0 + d * s / chords
            out.append(Vector((center.x + r_eff * math.cos(ang_s), center.y + r_eff * math.sin(ang_s))))
    return _dedupe(out, loop)


def _dedupe(points: list[Vector], loop: bool) -> list[Vector]:
    """Drop consecutive duplicate profile points (they would create zero-area faces)."""
    out = [points[0]]
    for p in points[1:]:
        if (p - out[-1]).length > 1e-7:
            out.append(p)
    if loop and len(out) > 1 and (out[0] - out[-1]).length <= 1e-7:
        out.pop()
    return out


def _lathe_bm(points: list[Vector], segments: int, loop: bool, caps: bool):
    if segments < 3:
        raise ValueError("lathe: segments must be >= 3")
    bm = bmesh.new()
    rings = []
    for p in points:
        if p.x <= 1e-9:
            rings.append([bm.verts.new((0.0, p.y, 0.0))])
        else:
            rings.append(
                [
                    bm.verts.new((p.x * math.cos(2 * math.pi * k / segments), p.y, p.x * math.sin(2 * math.pi * k / segments)))
                    for k in range(segments)
                ]
            )
    pairs = [(i, i + 1) for i in range(len(points) - 1)]
    if loop:
        pairs.append((len(points) - 1, 0))
    for i, j in pairs:
        a, b = rings[i], rings[j]
        if len(a) == 1 and len(b) == 1:
            continue
        for k in range(segments):
            k1 = (k + 1) % segments
            if len(a) == 1:
                bm.faces.new((a[0], b[k], b[k1]))
            elif len(b) == 1:
                bm.faces.new((a[k], b[0], a[k1]))
            else:
                bm.faces.new((a[k], b[k], b[k1], a[k1]))
    if caps and not loop:
        if len(rings[0]) > 1:
            bm.faces.new(rings[0])
        if len(rings[-1]) > 1:
            bm.faces.new(list(reversed(rings[-1])))
    return bm


def lathe(profile, at=(0.0, 0.0, 0.0), segments: int = 24, round: float = 0.0, round_segments: int = 2, loop: bool = False, caps: bool = True, axis: str = "y", **common):
    """Surface of revolution. `profile` is a list of (radius, y) points traced BOTTOM -> TOP along the OUTER surface
    (radius 0 points become poles). round=r fillets every corner of the profile with radius r (round_segments chords
    per corner, endpoints on the axis are not corners). loop=True closes the profile into a ring/shell (outer surface
    up, inner surface down, e.g. a torus or a hollow dome); caps=True closes an open profile that starts/ends off-axis.
    axis='x'|'y'|'z' picks the symmetry axis. Everything else: see the common keyword arguments."""
    pts = [Vector((float(r), float(y))) for r, y in profile]
    if len(pts) < 2:
        raise ValueError("lathe: profile needs at least 2 points")
    if round > 0:
        pts = _fillet(pts, round, max(1, int(round_segments)), loop)
    else:
        pts = _dedupe(pts, loop)
    bm = _lathe_bm(pts, int(segments), loop, caps)
    _orient(bm, axis)
    return _finish(bm, "Lathe", at, **common)


def _arc(cx: float, cy: float, rx: float, ry: float, a0: float, a1: float, n: int) -> list[tuple[float, float]]:
    return [(cx + rx * math.cos(a0 + (a1 - a0) * i / n), cy + ry * math.sin(a0 + (a1 - a0) * i / n)) for i in range(n + 1)]


def cylinder(r: float, h: float, at=(0.0, 0.0, 0.0), r2: float | None = None, axis: str = "y", bevel: float = 0.0, segments: int = 24, round_segments: int = 2, **common):
    """Cylinder / truncated cone: radius r at the bottom (-h/2), r2 at the top (default r), height h along `axis`.
    bevel=b rounds both rims with radius b (round_segments chords each)."""
    top = r if r2 is None else r2
    if r <= 0 or h <= 0 or top < 0:
        raise ValueError(f"cylinder(r={r}, h={h}, r2={r2}): r and h must be > 0, r2 >= 0")
    prof = [(0.0, -h / 2), (r, -h / 2), (top, h / 2), (0.0, h / 2)]
    return lathe(prof, at=at, segments=segments, round=bevel, round_segments=round_segments, axis=axis, **common)


def cone(r: float, h: float, at=(0.0, 0.0, 0.0), axis: str = "y", bevel: float = 0.0, segments: int = 24, **common):
    """Cone with its base (radius r) at -h/2 and its tip at +h/2 along `axis`."""
    return cylinder(r, h, at=at, r2=0.0, axis=axis, bevel=bevel, segments=segments, **common)


def sphere(r: float, at=(0.0, 0.0, 0.0), scale=(1.0, 1.0, 1.0), segments: int = 16, **common):
    """UV sphere (poles on the Y axis). Use scale=(sx, sy, sz) for ellipsoids (eyes, bushes, blobs)."""
    if r <= 0:
        raise ValueError(f"sphere(r={r}): r must be > 0")
    rings = max(4, segments // 2)
    prof = [(r * math.sin(math.pi * i / rings), -r * math.cos(math.pi * i / rings)) for i in range(rings + 1)]
    return lathe(prof, at=at, segments=segments, scale=scale, **common)


def dome(r: float, at=(0.0, 0.0, 0.0), scale=(1.0, 1.0, 1.0), segments: int = 16, axis: str = "y", **common):
    """Upper half sphere with a flat bottom disc at local y = 0 (`at` is the CENTER of the flat base)."""
    if r <= 0:
        raise ValueError(f"dome(r={r}): r must be > 0")
    rings = max(2, segments // 4)
    prof = [(0.0, 0.0)] + _arc(0.0, 0.0, r, r, 0.0, math.pi / 2, rings)
    return lathe(prof, at=at, segments=segments, scale=scale, axis=axis, **common)


def capsule(r: float, length: float, at=(0.0, 0.0, 0.0), axis: str = "y", segments: int = 16, **common):
    """Cylinder with hemispherical caps; `length` is the TOTAL end-to-end length (>= 2r) along `axis`."""
    if r <= 0 or length < 2 * r:
        raise ValueError(f"capsule(r={r}, length={length}): need r > 0 and length >= 2r")
    rings = max(2, segments // 4)
    half = length / 2
    bottom = _arc(0.0, -half + r, r, r, -math.pi / 2, 0.0, rings)
    top = _arc(0.0, half - r, r, r, 0.0, math.pi / 2, rings)
    prof = bottom + top
    return lathe(prof, at=at, segments=segments, axis=axis, **common)


def torus(R: float, r: float, at=(0.0, 0.0, 0.0), axis: str = "y", major_segments: int = 24, minor_segments: int = 8, **common):
    """Ring: major radius R (center of the tube), tube radius r, lying around `axis`."""
    if R <= r or r <= 0:
        raise ValueError(f"torus(R={R}, r={r}): need R > r > 0")
    prof = [(R + r * math.cos(2 * math.pi * k / minor_segments), r * math.sin(2 * math.pi * k / minor_segments)) for k in range(minor_segments)]
    return lathe(prof, at=at, segments=major_segments, loop=True, axis=axis, **common)


# --------------------------------------------------------------------------------------------------------------
# prismatic shapes (bmesh bevel)
# --------------------------------------------------------------------------------------------------------------


def mesh(vertices, faces, at=(0.0, 0.0, 0.0), **common):
    """Indexed, hand-profiled polygon mesh; local vertices in game axes, with the usual pivot/material options."""
    bm = bmesh.new()
    vs = [bm.verts.new(p) for p in vertices]
    for face in faces:
        bm.faces.new([vs[i] for i in face])
    return _finish(bm, "Mesh", at, **common)


def rounded_box(size, at=(0.0, 0.0, 0.0), bevel: float = 0.04, segments: int = 2, **common):
    """Box of size (w, h, d) = (x, y, z) with every edge rounded by `bevel` (segments facets per edge).
    bevel=0 gives a sharp box. At 2 segments a box costs ~110 tris; 1 segment (a soft chamfer) ~60."""
    w, h, d = size
    if min(w, h, d) <= 0:
        raise ValueError(f"rounded_box(size={size}): every size must be > 0")
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, calc_uvs=False)
    for v in bm.verts:
        v.co = Vector((v.co.x * w, v.co.y * h, v.co.z * d))
    _bevel(bm, min(bevel, 0.499 * min(w, h, d)), segments)
    return _finish(bm, "Box", at, **common)


def extrude(points, depth: float, plane: str = "xz", at=(0.0, 0.0, 0.0), bevel: float = 0.0, segments: int = 2, **common):
    """Prism: a 2D polygon extruded +-depth/2 along the plane's normal. `points` are (a, b) pairs in the plane's own
    axes, relative to the local origin: plane 'xz' -> (x, z) extruded along y (floor plans: L-shaped sofas, ponds);
    'xy' -> (x, y) along z (front views); 'yz' -> (y, z) along x (side views: ramps, slides). The polygon may be
    concave; either winding works. bevel rounds edges sharper than 30 deg."""
    if len(points) < 3 or depth <= 0:
        raise ValueError("extrude: need >= 3 points and depth > 0")

    def place(a: float, b: float, t: float) -> tuple[float, float, float]:
        if plane == "xz":
            return (a, t, b)
        if plane == "xy":
            return (a, b, t)
        if plane == "yz":
            return (t, a, b)
        raise ValueError(f"extrude: plane must be 'xy', 'xz' or 'yz', got {plane!r}")

    bm = bmesh.new()
    lo = [bm.verts.new(place(a, b, -depth / 2)) for a, b in points]
    hi = [bm.verts.new(place(a, b, depth / 2)) for a, b in points]
    n = len(points)
    bm.faces.new(lo)
    bm.faces.new(list(reversed(hi)))
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((lo[i], lo[j], hi[j], hi[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    _bevel(bm, min(bevel, 0.499 * depth), segments)
    return _finish(bm, "Extrude", at, **common)


def wedge(size, at=(0.0, 0.0, 0.0), bevel: float = 0.03, segments: int = 2, **common):
    """Ramp of size (w, h, d): full height at the back (-z), sloping down to zero height at the front (+z)."""
    w, h, d = size
    pts = [(-h / 2, -d / 2), (h / 2, -d / 2), (-h / 2, d / 2)]  # (y, z)
    return extrude(pts, w, plane="yz", at=at, bevel=bevel, segments=segments, **common)


# --------------------------------------------------------------------------------------------------------------
# combining / copying
# --------------------------------------------------------------------------------------------------------------


def combine_to_bmesh(parts, pivot_b, material=None):
    """Append the meshes of `parts` into ONE new bmesh, vertices in the world frame minus `pivot_b` (Blender axes).
    Face material indices are remapped onto the returned list of materials (or all set to 0 when `material` is
    given). Used by join() and by the framework's merge_static step."""
    bpy.context.view_layer.update()
    bm = bmesh.new()
    mats: list = [] if material is None else [material]
    for p in parts:
        me = p.data
        v0, f0 = len(bm.verts), len(bm.faces)
        bm.from_mesh(me)
        bm.verts.ensure_lookup_table()
        bm.faces.ensure_lookup_table()
        mw = Matrix.Translation(-pivot_b) @ p.matrix_world
        for v in bm.verts[v0:]:
            v.co = mw @ v.co
        for f in bm.faces[f0:]:
            if material is not None:
                f.material_index = 0
                continue
            m = me.materials[f.material_index] if f.material_index < len(me.materials) else None
            if m is None:
                raise ValueError(f"{p.name!r} has no material; pass material=... to the builder (or to join())")
            if m not in mats:
                mats.append(m)
            f.material_index = mats.index(m)
    return bm, mats


def join(name: str, parts, pivot=None, material=None, parent=None, keep: bool = False, extras=None):
    """Merge several objects made by the builders into ONE node called `name` (keeps per-face materials unless
    `material` is given). pivot = absolute position of the new node origin (default: the first part's origin).
    The parts are deleted. Use it for assemblies such as a brush (hub + bristles) or a eyelid pair."""
    require_building("join()")
    parts = list(parts)
    if not parts:
        raise ValueError("join(): no parts given")
    for p in parts:
        if p.type != "MESH":
            raise TypeError(f"join(): {p.name!r} is not a mesh")
        if p.children:
            raise ValueError(f"join(): part {p.name!r} has children; join leaf objects only")
    bpy.context.view_layer.update()
    pivot_b = Vector(parts[0].matrix_world.translation) if pivot is None else Vector(to_blender(pivot))
    bm, mats = combine_to_bmesh(parts, pivot_b, material)
    for p in parts:
        STATE.keep.discard(p.name)
        me = p.data
        bpy.data.objects.remove(p, do_unlink=True)
        if me.users == 0:
            bpy.data.meshes.remove(me)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    ob = _link(me, name, to_game_from_blender(pivot_b), None)
    _decorate(ob, parent, keep, extras)
    return ob


def to_game_from_blender(v) -> tuple[float, float, float]:
    return (float(v[0]), float(v[2]), -float(v[1]))


def mirror_x(obj, name: str | None = None, extras=None, keep: bool | None = None):
    """Mirror copy of a TOP-LEVEL mesh across the x = 0 plane (x -> -x, winding fixed). The L/R twin of a part:
    mirror_x(lid_l, name="Lid_R"). Custom properties are copied; `extras` overrides/extends them."""
    require_building("mirror_x()")
    if obj.type != "MESH" or obj.parent is not None:
        raise ValueError("mirror_x(): only for top-level mesh objects")
    new_name = name or auto_name("Mirror")
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    for v in bm.verts:
        v.co.x = -v.co.x
    bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    me = bpy.data.meshes.new(new_name)
    bm.to_mesh(me)
    bm.free()
    for m in obj.data.materials:
        me.materials.append(m)
    ob = bpy.data.objects.new(new_name, me)
    if ob.name != new_name:
        got = ob.name
        bpy.data.objects.remove(ob)
        bpy.data.meshes.remove(me)
        raise NameError(f"node name {new_name!r} is already used (Blender would rename it to {got!r})")
    bpy.context.scene.collection.objects.link(ob)
    ob.location = (-obj.location.x, obj.location.y, obj.location.z)
    for k in obj.keys():
        if not k.startswith("_"):
            ob[k] = obj[k]
    if extras:
        for k, v in extras.items():
            ob[k] = v
    if keep or (keep is None and obj.name in STATE.keep):
        STATE.keep.add(new_name)
    return ob
