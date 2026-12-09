"""Repository paths used by the build framework (everything is derived from this file's location)."""

from __future__ import annotations

import os

BLENDER_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # <repo>/assets/blender
ROOT = os.path.dirname(os.path.dirname(BLENDER_DIR))  # <repo>
CACHE_DIR = os.path.join(ROOT, "assets", ".cache")
STAGING = os.environ.get("ROBI_BUILD_STAGE")
MODELS_DIR = os.path.join(STAGING, "models") if STAGING else os.path.join(ROOT, "public", "models")
SIDECAR_DIR = os.path.join(STAGING or CACHE_DIR, "sidecars")
EXPORT_DIR = os.path.join(STAGING or CACHE_DIR, "export")
PREVIEW_DIR = os.path.join(CACHE_DIR, "previews")
CONVENTIONS = os.path.join(ROOT, "assets", "conventions.json")


def rel(path: str) -> str:
    """Repo-relative POSIX path for messages and markers."""
    return os.path.relpath(path, ROOT).replace(os.sep, "/")
