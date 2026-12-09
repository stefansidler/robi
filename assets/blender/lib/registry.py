"""Asset registry: the @asset decorator, collider helpers and module discovery."""

from __future__ import annotations

import importlib
import math
import os
import re
import traceback
from dataclasses import dataclass, field
from typing import Callable

CATEGORIES = ("robot", "station", "collectible", "indoor", "garden")
ORIGINS = ("floor_center", "floor", "keep")

# One module per build target, discovered by file name in assets/blender/. Missing modules are fine.
MODULES = ("robots", "docks", "collectibles", "props_indoor", "props_garden")

_ID = re.compile(r"^[a-z][a-z0-9_]*$")


def _finite(*values: float) -> bool:
    return all(isinstance(v, (int, float)) and math.isfinite(v) for v in values)


def box(x: float, z: float, hw: float, hd: float, rot: float = 0.0) -> dict:
    """Box collider in GAME axes, model space: center (x, z), half width hw (along local x), half depth hd
    (along local z), rotated by `rot` radians with the three.js rotation.y convention (+rot turns the box's local
    +z toward +x). Written to the manifest verbatim."""
    if not (_finite(x, z, hw, hd, rot) and hw > 0 and hd > 0):
        raise ValueError(f"box({x}, {z}, hw={hw}, hd={hd}, rot={rot}): values must be finite and hw, hd > 0")
    return {"kind": "box", "x": float(x), "z": float(z), "hw": float(hw), "hd": float(hd), "rot": float(rot)}


def circle(x: float, z: float, r: float) -> dict:
    """Circle collider in GAME axes, model space: center (x, z), radius r."""
    if not (_finite(x, z, r) and r > 0):
        raise ValueError(f"circle({x}, {z}, r={r}): values must be finite and r > 0")
    return {"kind": "circle", "x": float(x), "z": float(z), "r": float(r)}


@dataclass
class AssetDef:
    id: str
    category: str
    builder: Callable[[], None]
    colliders: list | None  # None = default for the category (see asset())
    tags: list = field(default_factory=list)
    merge_static: bool | None = None
    origin: str | None = None
    module: str = ""


REGISTRY: dict[str, AssetDef] = {}


def asset(
    id: str,
    category: str,
    colliders: list | None = None,
    tags=(),
    merge_static: bool | None = None,
    origin: str | None = None,
):
    """Declare an asset. Decorate a zero-argument builder function that creates the model in a clean scene.

    id           snake_case, becomes public/models/<id>.glb and the manifest key.
    category     'robot' | 'station' | 'collectible' | 'indoor' | 'garden'.
    colliders    list of box(...)/circle(...) in game axes, model space.
                 None -> indoor/garden: one box around the ground footprint (bbox in XZ);
                         robot/collectible: [] (not obstacles; deliberate, documented default);
                         station: not allowed, list the back/side walls explicitly.
                 []   -> drive-over (rugs, stepping stones).
    tags         free-form strings stored in the manifest (e.g. 'tall', 'pickable').
    merge_static merge static meshes into one mesh per material. Default True for collectibles/indoor/garden,
                 False for robot/station (their named parts must stay separate nodes).
    origin       'floor_center' (default for station/collectible/indoor/garden: bbox min y = 0, XZ bbox centered),
                 'floor' (default for robots: only min y = 0, your XZ origin is kept, the body center is the pivot),
                 'keep' (do not move anything; use with the 'floating' tag for things that hover).
    """

    def deco(fn):
        if not _ID.match(id):
            raise ValueError(f"asset id {id!r} must match {_ID.pattern} (snake_case)")
        if category not in CATEGORIES:
            raise ValueError(f"asset {id}: category {category!r} must be one of {CATEGORIES}")
        if origin is not None and origin not in ORIGINS:
            raise ValueError(f"asset {id}: origin {origin!r} must be one of {ORIGINS}")
        if id in REGISTRY:
            raise ValueError(f"asset id {id!r} is declared twice ({REGISTRY[id].module} and {fn.__module__})")
        cols = None if colliders is None else list(colliders)
        if cols is not None:
            for c in cols:
                if not isinstance(c, dict) or c.get("kind") not in ("box", "circle"):
                    raise ValueError(f"asset {id}: colliders must be built with box(...) / circle(...), got {c!r}")
        if category == "station" and not cols:
            raise ValueError(f"asset {id}: stations must declare their back and side walls via colliders=[box(...), ...]")
        REGISTRY[id] = AssetDef(
            id=id,
            category=category,
            builder=fn,
            colliders=cols,
            tags=[str(t) for t in tags],
            merge_static=merge_static,
            origin=origin,
            module=fn.__module__,
        )
        return fn

    return deco


def discover_modules(blender_dir: str) -> list[str]:
    """Known module names that exist as files in assets/blender/ (missing ones are tolerated silently)."""
    return [m for m in MODULES if os.path.isfile(os.path.join(blender_dir, m + ".py"))]


def import_modules(names: list[str]) -> dict[str, str]:
    """Import the given modules (registering their assets). Returns {module: traceback} for the ones that failed."""
    failed: dict[str, str] = {}
    for name in names:
        try:
            importlib.import_module(name)
        except Exception:  # noqa: BLE001 - reported per module, a broken module must not hide the others
            failed[name] = traceback.format_exc()
    return failed
