"""The per-asset pipeline: build -> freeze -> validate -> origin -> merge -> export -> inspect -> sidecar -> preview.

build_one() is called by build.py once per requested asset. Authors never import this module."""

from __future__ import annotations

import json
import math
import os
import struct
import time

import bpy
from mathutils import Vector

from . import paths
from .registry import AssetDef, box
from .scene import bbox_game, freeze, merge_static, normalize_origin, reset_scene, validate_scene
from .state import STATE

DEFAULT_ORIGIN = {
    "robot": "floor",  # the XZ origin is the body center (the robot rotates about it)
    "station": "floor_center",
    "collectible": "floor_center",
    "indoor": "floor_center",
    "garden": "floor_center",
}
DEFAULT_MERGE = {"robot": False, "station": False, "collectible": True, "indoor": True, "garden": True}

_EXPORT_OPTIONS = {
    "export_format": "GLB",
    "use_selection": True,
    "use_visible": False,
    "use_renderable": False,
    "use_active_collection": False,
    "use_active_scene": False,
    "export_apply": True,
    "export_yup": True,
    "export_extras": True,
    "export_normals": True,
    "export_tangents": False,
    "export_texcoords": False,
    "export_attributes": False,
    "export_vertex_color": "NONE",
    "export_materials": "EXPORT",
    "export_image_format": "NONE",
    "export_unused_images": False,
    "export_unused_textures": False,
    "export_cameras": False,
    "export_lights": False,
    "export_animations": False,
    "export_skins": False,
    "export_morph": False,
    "export_pointclouds": False,
    "export_gpu_instances": False,
    "export_hierarchy_flatten_objs": False,
    "export_draco_mesh_compression_enable": False,  # no decoders at runtime
    "export_meshopt_compression_enable": False,
    "export_use_gltfpack": False,
    # Leave export_loglevel unset: Blender 5.3's glTF add-on fails to initialize its logger otherwise.
}


def r4(v: float) -> float:
    """Round to 4 decimals and normalise -0.0 (manifest numbers are deterministic)."""
    return round(float(v), 4) + 0.0


def export_glb(filepath: str) -> None:
    """Export every object in the scene as ONE binary glTF: Y-up, +Z front, no cameras/lights/images/compression.
    Option names changed across Blender versions, so only options that exist (with valid enum values) are set."""
    props = bpy.ops.export_scene.gltf.get_rna_type().properties
    kwargs = {}
    for key, value in _EXPORT_OPTIONS.items():
        p = props.get(key)
        if p is None:
            continue
        if p.type == "ENUM" and len(p.enum_items) > 0 and value not in {i.identifier for i in p.enum_items}:
            continue
        kwargs[key] = value
    kwargs["filepath"] = filepath
    layer = bpy.context.view_layer
    objs = list(bpy.data.objects)
    for o in objs:
        o.select_set(True)
    layer.objects.active = objs[0]
    result = bpy.ops.export_scene.gltf(**kwargs)
    if "FINISHED" not in result:
        raise RuntimeError(f"glTF export returned {result}")


def read_glb(path: str) -> tuple[dict, int]:
    """(glTF JSON document, file size in bytes) of a .glb file."""
    with open(path, "rb") as f:
        data = f.read()
    magic, version, length = struct.unpack_from("<4sII", data, 0)
    if magic != b"glTF" or version != 2 or length != len(data):
        raise ValueError(f"{path}: not a valid GLB v2 file")
    chunk_len, chunk_type = struct.unpack_from("<I4s", data, 12)
    if chunk_type != b"JSON":
        raise ValueError(f"{path}: first chunk is not JSON")
    return json.loads(data[20 : 20 + chunk_len]), len(data)


def count_tris(doc: dict) -> int:
    """Triangles drawn by the model: per node that has a mesh, sum of primitive index counts / 3 (a mesh shared by
    several nodes counts once per node). Must stay identical to analyseGlb() in scripts/check-assets.mjs."""
    total = 0
    for node in doc.get("nodes", []):
        if "mesh" not in node:
            continue
        for prim in doc["meshes"][node["mesh"]]["primitives"]:
            if prim.get("mode", 4) != 4:
                raise ValueError("a primitive is not a triangle list")
            acc = prim["indices"] if "indices" in prim else prim["attributes"]["POSITION"]
            total += doc["accessors"][acc]["count"] // 3
    return total


def _round_collider(c: dict, dx: float, dz: float) -> dict:
    if c["kind"] == "circle":
        return {"kind": "circle", "x": r4(c["x"] + dx), "z": r4(c["z"] + dz), "r": r4(c["r"])}
    return {
        "kind": "box",
        "x": r4(c["x"] + dx),
        "z": r4(c["z"] + dz),
        "hw": r4(c["hw"]),
        "hd": r4(c["hd"]),
        "rot": r4(c["rot"]),
    }


def _resolve_colliders(defn: AssetDef, dx: float, dz: float, lo, hi) -> list:
    if defn.colliders is None:
        if defn.category in ("indoor", "garden"):
            return [_round_collider(box((lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2, (hi[0] - lo[0]) / 2, (hi[2] - lo[2]) / 2), 0.0, 0.0)]
        return []
    return [_round_collider(c, dx, dz) for c in defn.colliders]


def _read_park() -> dict:
    ob = bpy.data.objects["ParkSpot"]
    bpy.context.view_layer.update()
    t = ob.matrix_world.translation
    f = ob.matrix_world.to_3x3() @ Vector((0.0, -1.0, 0.0))  # facing = local -Y (Blender "front")
    heading = math.atan2(f.x, -f.y)
    # A float32 half turn may read back as -pi. Keep the public model convention unambiguous.
    heading = math.pi if abs(abs(heading) - math.pi) < 1e-6 else r4(heading)
    return {"x": r4(t.x), "z": r4(-t.y), "heading": heading}


def _check_park(defn: AssetDef) -> None:
    spots = [o for o in bpy.data.objects if o.name == "ParkSpot"]
    if defn.category == "station":
        if len(spots) != 1 or spots[0].type != "EMPTY":
            raise ValueError("a station must create exactly one Empty named ParkSpot (use park_spot(x, z, heading))")
    elif spots:
        raise ValueError(f"{defn.id}: only stations have a ParkSpot (category is {defn.category!r})")


def build_one(defn: AssetDef, preview: bool = False) -> dict:
    """Build, export and describe one asset. Returns {id, ms, info, warnings, changed[, preview, preview_ms]}.
    Raises on any problem (build.py reports it as a failure)."""
    t0 = time.perf_counter()
    reset_scene()
    STATE.building = True
    try:
        defn.builder()
    finally:
        STATE.building = False

    freeze()
    warnings = validate_scene()
    _check_park(defn)
    dx, dz = normalize_origin(defn.origin or DEFAULT_ORIGIN[defn.category])
    if defn.merge_static if defn.merge_static is not None else DEFAULT_MERGE[defn.category]:
        merge_static(defn.id)
    lo, hi = bbox_game()
    colliders = _resolve_colliders(defn, dx, dz, lo, hi)

    os.makedirs(paths.EXPORT_DIR, exist_ok=True)
    os.makedirs(paths.MODELS_DIR, exist_ok=True)
    os.makedirs(paths.SIDECAR_DIR, exist_ok=True)
    tmp = os.path.join(paths.EXPORT_DIR, f"{defn.id}.{os.getpid()}.glb")
    export_glb(tmp)
    doc, size = read_glb(tmp)
    tris = count_tris(doc)

    dest = os.path.join(paths.MODELS_DIR, f"{defn.id}.glb")
    changed = True
    if os.path.isfile(dest):
        with open(tmp, "rb") as a, open(dest, "rb") as b:
            changed = a.read() != b.read()
    if changed:
        os.replace(tmp, dest)  # atomic: a dev server never sees a half-written file
    else:
        os.remove(tmp)

    info: dict = {
        "id": defn.id,
        "file": f"models/{defn.id}.glb",
        "category": defn.category,
        "tris": tris,
        "bytes": size,
        "bbox": {"min": [r4(v) for v in lo], "max": [r4(v) for v in hi]},
        "colliders": colliders,
    }
    if defn.category == "station":
        info["park"] = _read_park()
    if defn.tags:
        info["tags"] = list(defn.tags)

    result: dict = {"id": defn.id, "info": info, "warnings": warnings, "changed": changed}
    if preview:
        from .preview import render_previews  # imported lazily: only needed (and slow) with --preview

        t1 = time.perf_counter()
        try:
            result["preview"] = render_previews(defn.id, info)
        except Exception as exc:  # noqa: BLE001 - the GLB is fine, only the PNG failed
            result["preview_error"] = f"{type(exc).__name__}: {exc}"
        result["preview_ms"] = round((time.perf_counter() - t1) * 1000)

    sidecar = os.path.join(paths.SIDECAR_DIR, f"{defn.id}.json")
    with open(sidecar + f".{os.getpid()}", "w", encoding="utf-8") as f:
        json.dump({"info": info, "warnings": warnings}, f, indent=2)
        f.write("\n")
    os.replace(sidecar + f".{os.getpid()}", sidecar)
    result["ms"] = round((time.perf_counter() - t0) * 1000)
    return result
