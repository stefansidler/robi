"""Axes: authors think in GAME axes (x right, y up, z toward the model's front); Blender stores Z-up / front = -Y.

game (x, y, z)  ->  Blender (x, -z, y)        Blender (bx, by, bz)  ->  game (bx, bz, -by)

The conversion matrix GAME_TO_BLENDER is a proper rotation (+90 deg about X), so winding order and normals survive
it unchanged. A yaw `h` about game Y equals a Blender rotation about Z by `h`.
"""

from __future__ import annotations

import math

from mathutils import Matrix, Vector

GAME_TO_BLENDER = Matrix(((1.0, 0.0, 0.0), (0.0, 0.0, -1.0), (0.0, 1.0, 0.0)))
BLENDER_TO_GAME = GAME_TO_BLENDER.inverted()


def deg(degrees: float) -> float:
    """Degrees -> radians (rotations everywhere in the API are radians)."""
    return math.radians(degrees)


def to_blender(x, y=None, z=None) -> tuple[float, float, float]:
    """Game-axes point -> Blender coordinates. Accepts (x, y, z) or one 3-sequence."""
    if y is None:
        x, y, z = x
    return (float(x), -float(z), float(y))


def to_game(x, y=None, z=None) -> tuple[float, float, float]:
    """Blender coordinates -> game-axes point. Accepts (x, y, z) or one 3-sequence."""
    if y is None:
        x, y, z = x
    return (float(x), float(z), -float(y))


def euler_matrix(rot) -> Matrix:
    """3x3 rotation matrix for a three.js 'XYZ' Euler (rx, ry, rz) in radians, in game axes (R = Rx @ Ry @ Rz)."""
    rx, ry, rz = rot
    return Matrix.Rotation(rx, 3, "X") @ Matrix.Rotation(ry, 3, "Y") @ Matrix.Rotation(rz, 3, "Z")


def vec(v) -> Vector:
    return Vector((float(v[0]), float(v[1]), float(v[2])))
