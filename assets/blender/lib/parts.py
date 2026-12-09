"""Scene-graph helpers: empties, the station ParkSpot, parenting, custom properties (glTF extras), exact names."""

from __future__ import annotations

import math

import bpy
from mathutils import Matrix

from .axes import to_blender, to_game
from .state import STATE, require_building

_EXTRA_TYPES = (bool, int, float, str)


def _check_extra(key: str, value) -> None:
    ok = isinstance(value, _EXTRA_TYPES) or (
        isinstance(value, (list, tuple)) and value and all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in value)
    )
    if not ok:
        raise TypeError(f"extra {key!r}: value must be a bool, int, float, str or a list of numbers, got {value!r}")
    if isinstance(value, float) and not math.isfinite(value):
        raise ValueError(f"extra {key!r} must be finite, got {value}")


def set_extras(obj, **props) -> None:
    """Attach custom properties to a node; they arrive in three.js as `node.userData.<key>` (glTF extras).
    Example: set_extras(lid_l, closedRotX=3.14159). Values: bool/int/float/str or a list of numbers."""
    for k, v in props.items():
        _check_extra(k, v)
        obj[k] = list(v) if isinstance(v, tuple) else v


def empty(name: str, at=(0.0, 0.0, 0.0), parent=None, extras=None, size: float = 0.1):
    """Create an Empty node (a pure transform: markers, pivots, groups). Position `at` in game axes (model space).
    Empties never keep a rotation in the export (only ParkSpot does, via park_spot())."""
    require_building("empty()")
    ob = bpy.data.objects.new(name, None)
    if ob.name != name:
        got = ob.name
        bpy.data.objects.remove(ob)
        raise NameError(f"node name {name!r} is already used (Blender would rename it to {got!r})")
    ob.empty_display_type = "PLAIN_AXES"
    ob.empty_display_size = size
    bpy.context.scene.collection.objects.link(ob)
    ob.location = to_blender(at)
    if parent is not None:
        set_parent(ob, parent)
    if extras:
        set_extras(ob, **extras)
    return ob


def park_spot(x: float, z: float, heading: float = math.pi):
    """Station docking spot: creates the Empty "ParkSpot" at game (x, z) on the floor, facing `heading`.
    heading is the three.js rotation.y convention: the robot's forward is (sin h, cos h) in the xz plane, so
    h = math.pi faces -Z (the back wall of an unrotated station) and h = 0 faces +Z.
    The manifest `park` is derived from this empty (position + facing = its local -Y axis, Blender's "front")
    after the framework normalised the origin. Stations must create exactly one ParkSpot."""
    require_building("park_spot()")
    ob = empty("ParkSpot", at=(x, 0.0, z), size=0.25)
    ob.empty_display_type = "SINGLE_ARROW"
    ob.rotation_euler = (0.0, 0.0, float(heading))
    return ob


def set_parent(child, parent) -> None:
    """Make `child` a glTF child node of `parent`, keeping its world position (nodes are translation-only, so the
    child's local position = world - parent world). Useful for animated groups (e.g. a wheel + its hubcap)."""
    bpy.context.view_layer.update()
    world = child.matrix_world.copy()
    child.parent = parent
    child.matrix_parent_inverse = Matrix.Identity(4)
    child.location = world.translation - parent.matrix_world.translation


def rename(obj, name: str):
    """Give `obj` the exact node name `name` (raises instead of letting Blender append '.001')."""
    old = obj.name
    if old == name:
        return obj
    other = bpy.data.objects.get(name)
    if other is not None and other is not obj:
        raise NameError(f"cannot rename {old!r} to {name!r}: that node name is already used")
    obj.name = name
    if obj.name != name:
        raise NameError(f"Blender renamed {name!r} to {obj.name!r}")
    if obj.type == "MESH" and obj.data.users == 1 and bpy.data.meshes.get(name) is None:
        obj.data.name = name
    if old in STATE.keep:
        STATE.keep.discard(old)
        STATE.keep.add(name)
    return obj


def pos(obj) -> tuple[float, float, float]:
    """World position of a node's origin in game axes (x right, y up, z front)."""
    bpy.context.view_layer.update()
    return to_game(obj.matrix_world.translation)


def place(obj, at) -> None:
    """Move a node (origin AND geometry) to the game-axes world position `at`. Only for top-level nodes without a
    parent; children keep their world position through set_parent() semantics at creation time only."""
    if obj.parent is not None:
        raise ValueError(f"place(): {obj.name!r} has a parent; place top-level nodes only")
    obj.location = to_blender(at)
