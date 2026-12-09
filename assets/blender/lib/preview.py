"""Preview renders (Eevee, fast) so an asset can be judged without opening the game.

Two PNGs per asset in assets/.cache/previews/:
    <id>.png      3/4 'game camera' view from the front (+Z), ~50 deg elevation, soft 3-point light
    <id>_top.png  orthographic top view; screen-up = the model's back (-Z), the robot's front points DOWN the image.
                  Collider outlines (magenta) and the station ParkSpot (green ring = robot size + facing arrow)
                  are drawn on top of the model.
Both show a floor grid: bold lines every 1 u (darker lines through x = 0 and z = 0) and, for small assets, finer
lines every 0.25 u (0.05 u for tiny collectibles), so scale is obvious at a glance.

Called from export.build_one() right after the GLB export, in the same Blender scene (the scene is reset before
the next asset, so everything created here disappears)."""

from __future__ import annotations

import itertools
import math
import os
import warnings

import bmesh
import bpy
from mathutils import Vector

from . import paths
from .axes import to_blender

SIZE = 640
SAMPLES = 32
FOV = math.radians(35.0)  # the game camera uses a narrow FOV from a distance
ELEVATION = math.radians(50.0)
AZIMUTH = math.radians(22.0)  # camera swings a little to the right of straight-on, shows the right side
MARGIN = 1.12  # framing margin around the bbox

FLOOR = (0.62, 0.64, 0.66)
GRID_MINOR = (0.50, 0.52, 0.54)
GRID_MAJOR = (0.36, 0.38, 0.40)
GRID_AXIS = (0.22, 0.24, 0.26)
COLLIDER = (1.0, 0.04, 0.55)
PARK = (0.02, 0.9, 0.25)

LIGHTS = (  # (name, direction TO the light in Blender axes (x right, -y front, z up), energy, rgb, angle deg)
    ("Key", (-0.45, -0.55, 0.70), 2.6, (1.0, 0.97, 0.92), 18.0),
    ("Fill", (0.85, -0.30, 0.35), 0.9, (0.9, 0.95, 1.0), 30.0),
    ("Rim", (0.15, 0.90, 0.45), 1.1, (1.0, 1.0, 1.0), 25.0),
)


def _node_material(name: str, color, rough: float = 1.0, emission: float = 0.0):
    m = bpy.data.materials.new(name)
    if m.node_tree is None:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Roughness"].default_value = rough
    if "Specular IOR Level" in b.inputs:
        b.inputs["Specular IOR Level"].default_value = 0.0
    if emission > 0:
        b.inputs["Base Color"].default_value = (0.0, 0.0, 0.0, 1.0)
        b.inputs["Emission Color"].default_value = (*color, 1.0)
        b.inputs["Emission Strength"].default_value = emission
    else:
        b.inputs["Base Color"].default_value = (*color, 1.0)
    return m


def _polys_object(name: str, polys, z: float, material):
    """One mesh made of flat polygons at height z; each poly is a list of (x, y) points in Blender axes."""
    bm = bmesh.new()
    for pts in polys:
        bm.faces.new([bm.verts.new((x, y, z)) for x, y in pts])
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(material)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def _rect(x0: float, y0: float, x1: float, y1: float):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


def _segment(p, q, w: float):
    d = Vector((q[0] - p[0], q[1] - p[1]))
    if d.length < 1e-9:
        return _rect(p[0] - w / 2, p[1] - w / 2, p[0] + w / 2, p[1] + w / 2)
    d.normalize()
    n = Vector((-d.y, d.x)) * (w / 2)
    return [(p[0] - n.x, p[1] - n.y), (q[0] - n.x, q[1] - n.y), (q[0] + n.x, q[1] + n.y), (p[0] + n.x, p[1] + n.y)]


def _ring(cx: float, cy: float, r: float, w: float, n: int = 48):
    polys = []
    for i in range(n):
        a0, a1 = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n
        ri, ro = r - w / 2, r + w / 2
        polys.append(
            [
                (cx + ri * math.cos(a0), cy + ri * math.sin(a0)),
                (cx + ro * math.cos(a0), cy + ro * math.sin(a0)),
                (cx + ro * math.cos(a1), cy + ro * math.sin(a1)),
                (cx + ri * math.cos(a1), cy + ri * math.sin(a1)),
            ]
        )
    return polys


def _grid_polys(half: float, step: float, w: float, skip_integers: bool, reach: float):
    polys = []
    n = int(reach / step + 1e-6)
    for i in range(-n, n + 1):
        c = i * step
        if skip_integers and abs(c - round(c)) < 1e-6:
            continue
        polys.append(_rect(c - w / 2, -half, c + w / 2, half))
        polys.append(_rect(-half, c - w / 2, half, c + w / 2))
    return polys


def _setup_scene(scene) -> None:
    scene.render.engine = "BLENDER_EEVEE"
    scene.eevee.taa_render_samples = SAMPLES
    scene.render.resolution_x = SIZE
    scene.render.resolution_y = SIZE
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = False
    scene.render.use_file_extension = False
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0
    scene.view_settings.gamma = 1.0
    world = bpy.data.worlds.new("PreviewWorld")
    scene.world = world
    if world.node_tree is None:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (0.80, 0.85, 0.95, 1.0)  # soft cool ambient
    bg.inputs["Strength"].default_value = 0.55


def _add_lights() -> None:
    for name, to_light, energy, rgb, angle in LIGHTS:
        data = bpy.data.lights.new(name, "SUN")
        data.energy = energy
        data.color = rgb
        data.angle = math.radians(angle)
        ob = bpy.data.objects.new(name, data)
        ob.rotation_euler = (-Vector(to_light).normalized()).to_track_quat("-Z", "Y").to_euler()
        bpy.context.scene.collection.objects.link(ob)


def _add_camera(name: str):
    data = bpy.data.cameras.new(name)
    data.clip_start = 0.05
    data.clip_end = 300.0
    ob = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def _render(scene, cam, path: str) -> None:
    scene.camera = cam
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    if not os.path.isfile(path):
        raise RuntimeError(f"Blender did not write {path}")


def _perspective(cam, lo, hi) -> float:
    """Place the 3/4 game camera so that the whole bbox fits with a margin. Returns the camera distance."""
    center = (lo + hi) / 2.0
    d = Vector((math.sin(AZIMUTH) * math.cos(ELEVATION), -math.cos(AZIMUTH) * math.cos(ELEVATION), math.sin(ELEVATION)))
    f = -d
    right = f.cross(Vector((0.0, 0.0, 1.0))).normalized()
    up = right.cross(f)
    k = math.tan(FOV / 2.0) / MARGIN
    dist = 0.0
    for cx, cy, cz in itertools.product((lo.x, hi.x), (lo.y, hi.y), (lo.z, hi.z)):
        o = Vector((cx, cy, cz)) - center
        dist = max(dist, max(abs(o.dot(right)), abs(o.dot(up))) / k - o.dot(f))
    cam.data.type = "PERSP"
    cam.data.angle = FOV
    cam.location = center + d * dist
    cam.rotation_euler = f.to_track_quat("-Z", "Y").to_euler()
    return dist


def _overlays(info: dict, z: float) -> None:
    quads = []
    w = 0.03
    for c in info["colliders"]:
        if c["kind"] == "circle":
            quads += _ring(c["x"], -c["z"], c["r"], w)
            continue
        a = c["rot"]
        pts = []
        for lx, lz in ((-c["hw"], -c["hd"]), (c["hw"], -c["hd"]), (c["hw"], c["hd"]), (-c["hw"], c["hd"])):
            wx = c["x"] + lx * math.cos(a) + lz * math.sin(a)
            wz = c["z"] - lx * math.sin(a) + lz * math.cos(a)
            pts.append((wx, -wz))
        for i in range(4):
            quads.append(_segment(pts[i], pts[(i + 1) % 4], w))
    if quads:
        _polys_object("PreviewColliders", quads, z, _node_material("PreviewColliderMat", COLLIDER, emission=2.0))
    park = info.get("park")
    if park:
        mat = _node_material("PreviewParkMat", PARK, emission=2.0)
        px, py = park["x"], -park["z"]
        fx, fy = math.sin(park["heading"]), -math.cos(park["heading"])
        tip = (px + fx * 0.5, py + fy * 0.5)
        n = (-fy * 0.12, fx * 0.12)
        base = (px + fx * 0.36, py + fy * 0.36)
        polys = _ring(px, py, 0.62 if info["id"] == "station_mower" else 0.5, 0.03)
        polys.append(_segment((px, py), base, 0.04))
        polys.append([(base[0] + n[0], base[1] + n[1]), (tip[0], tip[1]), (base[0] - n[0], base[1] - n[1])])
        _polys_object("PreviewPark", polys, z + 0.001, mat)


def render_previews(asset_id: str, info: dict) -> dict:
    """Render <id>.png and <id>_top.png into assets/.cache/previews/ and return their repo-relative paths."""
    os.makedirs(paths.PREVIEW_DIR, exist_ok=True)
    scene = bpy.context.scene
    _setup_scene(scene)
    _add_lights()

    gl, gh = info["bbox"]["min"], info["bbox"]["max"]
    lo = Vector(to_blender(gl))
    hi = Vector(to_blender(gh))
    lo, hi = Vector(map(min, lo, hi)), Vector(map(max, lo, hi))  # Blender axes flip the sign of z -> y
    size = max(gh[0] - gl[0], gh[2] - gl[2], 0.2)

    cam = _add_camera("PreviewCam")
    dist = _perspective(cam, lo, hi)

    half = min(40.0, max(6.0, math.ceil(dist * 1.2 + size)))
    floor_mat = _node_material("PreviewFloor", FLOOR)
    _polys_object("PreviewFloor", [_rect(-120, -120, 120, 120)], -0.002, floor_mat)
    wmaj = max(0.012, 0.0022 * dist)
    wmin = max(0.006, 0.0012 * dist)
    if size <= 0.6:
        step = 0.05
    elif size <= 1.7:
        step = 0.25
    else:
        step = 0.0
    if step:
        reach = min(half, size * 1.6 + 0.5)
        _polys_object("PreviewGridMinor", _grid_polys(reach, step, wmin, True, reach), -0.0015, _node_material("PreviewGridMinor", GRID_MINOR))
    _polys_object("PreviewGridMajor", _grid_polys(half, 1.0, wmaj, False, half), -0.001, _node_material("PreviewGridMajor", GRID_MAJOR))
    axes = [_rect(-wmaj * 0.75, -half, wmaj * 0.75, half), _rect(-half, -wmaj * 0.75, half, wmaj * 0.75)]
    _polys_object("PreviewGridAxes", axes, -0.0005, _node_material("PreviewGridAxes", GRID_AXIS))

    out = {}
    persp_path = os.path.join(paths.PREVIEW_DIR, f"{asset_id}.png")
    _render(scene, cam, persp_path)
    out["persp"] = paths.rel(persp_path)

    top = _add_camera("PreviewTopCam")
    center = (lo + hi) / 2.0
    top.data.type = "ORTHO"
    top.data.ortho_scale = max(1.2, size * 1.25 + 0.4, (hi.y - lo.y) * 1.25 + 0.4)
    top.location = (center.x, center.y, hi.z + 20.0)
    top.rotation_euler = (0.0, 0.0, 0.0)
    _overlays(info, hi.z + 0.5)
    top_path = os.path.join(paths.PREVIEW_DIR, f"{asset_id}_top.png")
    _render(scene, top, top_path)
    out["top"] = paths.rel(top_path)
    return out
