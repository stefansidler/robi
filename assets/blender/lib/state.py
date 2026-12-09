"""Per-asset build state shared by the helper modules (reset by scene.reset_scene() before every asset)."""

from __future__ import annotations


class _State:
    building = False  # True only while an asset builder runs; mat()/shape helpers refuse to run at import time
    counters: dict = {}  # auto-name counters per kind: Box_1, Cylinder_2, ...
    materials: dict = {}  # name -> (spec, bpy.types.Material)
    keep: set = set()  # object names that must survive merge_static as separate nodes


STATE = _State()


def reset_state() -> None:
    STATE.building = False
    STATE.counters = {}
    STATE.materials = {}
    STATE.keep = set()


def require_building(what: str) -> None:
    if not STATE.building:
        raise RuntimeError(
            f"{what} was called outside an asset builder. Create materials and geometry INSIDE the function "
            "decorated with @asset (module-level code runs before the scene is reset)."
        )


def auto_name(kind: str) -> str:
    """Clean auto name such as Box_1 (never a Blender '.001' suffix)."""
    n = STATE.counters.get(kind, 0) + 1
    STATE.counters[kind] = n
    return f"{kind}_{n}"
