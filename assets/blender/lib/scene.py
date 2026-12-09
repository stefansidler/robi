"""Framework stages around an asset builder: reset the Blender state, freeze transforms, validate names, normalise
the origin, merge static meshes. Authors never call these; build_one() in export.py does."""

from __future__ import annotations

import math
import re

import bmesh
import bpy
from mathutils import Matrix, Vector

from .axes import to_blender
from .shapes import combine_to_bmesh
from .state import STATE, reset_state

SUFFIX = re.compile(r"\.\d{3,}$")  # what Blender appends on a name clash: Eye_L.001

_DATA_COLLECTIONS = (
    "meshes",
    "curves",
    "metaballs",
    "cameras",
    "lights",
    "lightprobes",
    "materials",
    "images",
    "textures",
    "node_groups",
    "worlds",
    "collections",
    "armatures",
    "grease_pencils",
    "volumes",
    "pointclouds",
)


def reset_scene() -> None:
    """Clean slate: no objects, meshes, materials, collections, cameras, lights, worlds; orphans purged so that names
    such as BodyPaint never get a '.001' suffix. Also resets the per-asset helper state."""
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for attr in _DATA_COLLECTIONS:
        coll = getattr(bpy.data, attr, None)
        if coll is None:
            continue
        for block in list(coll):
            try:
                coll.remove(block)
            except (RuntimeError, ReferenceError):
                pass
    bpy.data.orphans_purge(do_local_ids=True, do_linked_ids=True, do_recursive=True)
    reset_state()


def all_objects() -> list:
    return list(bpy.data.objects)


def roots() -> list:
    return [o for o in bpy.data.objects if o.parent is None]


# --------------------------------------------------------------------------------------------------------------
# freeze: bake modifiers, rotation and scale; every node becomes translation-only
# --------------------------------------------------------------------------------------------------------------


def freeze() -> None:
    """Bake modifiers and each node's world rotation/scale into its vertices, so every exported node is
    translation-only (local axes == model axes). The hierarchy is kept with identity parent inverses. The only node
    that keeps a rotation is the station's ParkSpot empty (reduced to a pure heading about Z, made top-level)."""
    objs = list(bpy.data.objects)
    bpy.context.view_layer.update()
    depsgraph = bpy.context.evaluated_depsgraph_get()
    world = {o: o.matrix_world.copy() for o in objs}
    parent = {o: o.parent for o in objs}

    for o in objs:
        if o.type == "EMPTY":
            continue
        if o.type != "MESH":
            raise TypeError(
                f"node {o.name!r} is a {o.type}; only meshes and empties can be exported. Convert it to a mesh "
                "(or build it with the lib.shapes helpers)."
            )
        old = o.data
        me = bpy.data.meshes.new_from_object(o.evaluated_get(depsgraph), preserve_all_data_layers=True, depsgraph=depsgraph)
        lin = world[o].to_3x3()
        me.transform(lin.to_4x4())
        if lin.determinant() < 0:  # mirrored: restore outward winding
            bm = bmesh.new()
            bm.from_mesh(me)
            bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
            bm.to_mesh(me)
            bm.free()
        o.modifiers.clear()
        o.data = me
        if old.users == 0:
            bpy.data.meshes.remove(old)
        if bpy.data.meshes.get(o.name) is None:
            me.name = o.name

    for o in objs:
        p = parent[o]
        if o.name == "ParkSpot":
            f = world[o].to_3x3() @ Vector((0.0, -1.0, 0.0))  # facing = local -Y, Blender's "front"
            heading = math.atan2(f.x, -f.y)
            o.parent = None
            o.matrix_parent_inverse = Matrix.Identity(4)
            o.location = world[o].translation
            o.rotation_mode = "XYZ"
            o.rotation_euler = (0.0, 0.0, heading)
            o.scale = (1.0, 1.0, 1.0)
            continue
        o.parent = p
        o.matrix_parent_inverse = Matrix.Identity(4)
        o.location = world[o].translation - (world[p].translation if p is not None else Vector((0.0, 0.0, 0.0)))
        o.rotation_mode = "XYZ"
        o.rotation_euler = (0.0, 0.0, 0.0)
        o.scale = (1.0, 1.0, 1.0)
        o.delta_location = (0.0, 0.0, 0.0)
        o.delta_rotation_euler = (0.0, 0.0, 0.0)
        o.delta_scale = (1.0, 1.0, 1.0)
    bpy.context.view_layer.update()


# --------------------------------------------------------------------------------------------------------------
# validation
# --------------------------------------------------------------------------------------------------------------


def validate_scene() -> list[str]:
    """Hard errors raise; returns a list of soft warnings. Rules: exact names (no '.001'), every mesh has faces and
    materials, materials are named exactly and used, nothing but meshes and empties."""
    warnings: list[str] = []
    objs = list(bpy.data.objects)
    if not objs:
        raise ValueError("the builder created no objects")
    for o in objs:
        if SUFFIX.search(o.name):
            raise NameError(
                f"node name {o.name!r} ends in a Blender duplicate suffix; a name was used twice. "
                "Give every part a unique, exact name."
            )
        if o.type == "MESH":
            me = o.data
            if not me.polygons:
                raise ValueError(f"mesh node {o.name!r} has no faces")
            if not me.materials or any(m is None for m in me.materials):
                raise ValueError(f"mesh node {o.name!r} has no material (pass material=mat(...))")
            for m in me.materials:
                if SUFFIX.search(m.name):
                    raise NameError(f"material {m.name!r} ends in a Blender duplicate suffix; use one exact name per material")
    used = {m.name for o in objs if o.type == "MESH" for m in o.data.materials}
    if len(used) > 4:
        warnings.append(f"{len(used)} materials ({', '.join(sorted(used))}); the style guide allows at most 4 per asset")
    return warnings


# --------------------------------------------------------------------------------------------------------------
# bounding box, origin, merge
# --------------------------------------------------------------------------------------------------------------


def bbox_game():
    """World bounding box of all mesh vertices in GAME axes: ((minx, miny, minz), (maxx, maxy, maxz)).
    Valid after freeze() (nodes are translation-only, so world = node world translation + vertex)."""
    bpy.context.view_layer.update()
    lo = [math.inf] * 3
    hi = [-math.inf] * 3
    for o in bpy.data.objects:
        if o.type != "MESH":
            continue
        t = o.matrix_world.translation
        for v in o.data.vertices:
            bx, by, bz = v.co.x + t.x, v.co.y + t.y, v.co.z + t.z
            gx, gy, gz = bx, bz, -by
            if gx < lo[0]:
                lo[0] = gx
            if gx > hi[0]:
                hi[0] = gx
            if gy < lo[1]:
                lo[1] = gy
            if gy > hi[1]:
                hi[1] = gy
            if gz < lo[2]:
                lo[2] = gz
            if gz > hi[2]:
                hi[2] = gz
    if not all(math.isfinite(c) for c in lo + hi):
        raise ValueError("the asset has no geometry")
    return tuple(lo), tuple(hi)


def normalize_origin(origin: str) -> tuple[float, float]:
    """Move the whole asset so that the origin convention holds. 'floor_center': min y = 0 and the XZ bbox centered
    on the origin; 'floor': only min y = 0; 'keep': nothing. Returns the (dx, dz) shift in game axes (apply it to
    colliders, which are authored in the same coordinates as the geometry)."""
    if origin == "keep":
        return 0.0, 0.0
    lo, hi = bbox_game()
    dx = -(lo[0] + hi[0]) / 2.0 if origin == "floor_center" else 0.0
    dz = -(lo[2] + hi[2]) / 2.0 if origin == "floor_center" else 0.0
    dy = -lo[1]
    dx, dy, dz = (0.0 if abs(v) < 1e-9 else v for v in (dx, dy, dz))
    shift = Vector(to_blender((dx, dy, dz)))
    for o in roots():
        o.location = o.location + shift
    bpy.context.view_layer.update()
    return dx, dz


def merge_static(asset_id: str) -> None:
    """Merge all mesh nodes that are not marked keep=True into ONE top-level mesh per material (named
    '<asset_id>_<Material>', origin at the model origin). Empties and keep=True meshes stay as they are; children of
    merged nodes are re-parented to the nearest surviving ancestor with their world position preserved."""
    bpy.context.view_layer.update()
    mergeable = [o for o in bpy.data.objects if o.type == "MESH" and o.name not in STATE.keep]
    if not mergeable:
        return
    world_t = {o: o.matrix_world.translation.copy() for o in bpy.data.objects}
    merged = set(mergeable)

    bm, mats = combine_to_bmesh(mergeable, Vector((0.0, 0.0, 0.0)))
    new_meshes = []
    for idx, m in enumerate(mats):
        part = bm.copy()
        bmesh.ops.delete(part, geom=[f for f in part.faces if f.material_index != idx], context="FACES")
        for f in part.faces:
            f.material_index = 0
        name = f"{asset_id}_{m.name}"
        if bpy.data.objects.get(name) is not None and bpy.data.objects[name] not in merged:
            part.free()
            raise NameError(f"cannot create merged node {name!r}: a node with that name exists")
        new_meshes.append((name, part, m))
    bm.free()

    survivors = [o for o in bpy.data.objects if o not in merged]
    for o in survivors:  # re-parent before the merged parents disappear
        p = o.parent
        changed = False
        while p is not None and p in merged:
            p = p.parent
            changed = True
        if changed:
            o.parent = p
            o.matrix_parent_inverse = Matrix.Identity(4)
            o.location = world_t[o] - (world_t[p] if p is not None else Vector((0.0, 0.0, 0.0)))

    for o in mergeable:
        me = o.data
        bpy.data.objects.remove(o, do_unlink=True)
        if me.users == 0:
            bpy.data.meshes.remove(me)

    for name, part, m in new_meshes:
        me = bpy.data.meshes.new(name)
        part.to_mesh(me)
        part.free()
        me.materials.append(m)
        ob = bpy.data.objects.new(name, me)
        if ob.name != name:
            raise NameError(f"merged node name {name!r} was taken")
        bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.update()
