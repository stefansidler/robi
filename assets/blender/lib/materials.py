"""Material factory: flat Principled BSDF colors, no textures."""

from __future__ import annotations

import warnings

import bpy

from .colors import color as resolve_color
from .state import STATE, require_building

MAX_EMISSION = 2.0  # style guide: emission only for LEDs/beacons/stars/screens, strength <= 2
MAX_METAL = 0.4  # style guide: metallic 0, steel parts <= 0.4


def mat(name: str, color, rough: float = 0.6, metal: float = 0.0, emissive=None, strength: float = 1.0):
    """Create (or fetch) the material `name` for the asset being built.

    color     PALETTE key, '#RRGGBB' (sRGB) or an sRGB (r, g, b) tuple of 0..1 floats.
    rough     roughness 0..1 (style guide: 0.55-0.8, matte plastic).
    metal     metallic 0..0.4 (style guide: 0, steel parts <= 0.4).
    emissive  None, a color (same forms as `color`) or True (= glow in the base color) -> emissive variant,
              e.g. LedMat / BeaconMat / stars. strength <= 2.
    The same name with identical parameters returns the same Material; the same name with different parameters
    raises (materials are unique by name so exported names never get '.001'). Call it INSIDE the builder.
    Back-face culling is on (single-sided), as the style guide forbids double-sided planes.
    """
    require_building("mat()")
    if not isinstance(name, str) or not name:
        raise ValueError("mat(): name must be a non-empty string")
    if not 0.0 <= rough <= 1.0:
        raise ValueError(f"mat({name!r}): rough must be within 0..1, got {rough}")
    if not 0.0 <= metal <= MAX_METAL:
        raise ValueError(f"mat({name!r}): metal must be within 0..{MAX_METAL} (style guide), got {metal}")
    base = resolve_color(color)
    glow = None
    if emissive is not None and emissive is not False:
        glow = base if emissive is True else resolve_color(emissive)
        if not 0.0 < strength <= MAX_EMISSION:
            raise ValueError(f"mat({name!r}): emission strength must be within (0, {MAX_EMISSION}] (style guide), got {strength}")
    spec = (tuple(round(c, 6) for c in base), round(rough, 6), round(metal, 6), None if glow is None else tuple(round(c, 6) for c in glow), round(strength, 6) if glow else 0.0)

    cached = STATE.materials.get(name)
    if cached is not None:
        if cached[0] != spec:
            raise ValueError(f"material {name!r} is already defined with different parameters; use another material name")
        return cached[1]

    m = bpy.data.materials.new(name)
    if m.name != name:
        raise NameError(f"material name {name!r} is taken (got {m.name!r}); the scene was not clean")
    if m.node_tree is None:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")  # use_nodes is deprecated in 5.x but still needed on older defaults
            m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*base, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if glow is not None:
        bsdf.inputs["Emission Color"].default_value = (*glow, 1.0)
        bsdf.inputs["Emission Strength"].default_value = strength
    else:
        bsdf.inputs["Emission Strength"].default_value = 0.0
    m.use_backface_culling = True
    m.diffuse_color = (*base, 1.0)  # viewport color, handy when a human opens the scene
    STATE.materials[name] = (spec, m)
    return m
