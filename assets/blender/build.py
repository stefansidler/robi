"""Blender entry point of the asset pipeline. Run it through `npm run assets` (scripts/build-assets.mjs), which
starts ONE Blender process for all requested targets:

    blender --background --factory-startup --python-exit-code 1 --python assets/blender/build.py -- [options] [targets]

options   --preview   also render assets/.cache/previews/<id>.png and <id>_top.png
          --list      only print the registered assets
targets   a module name (robots, docks, collectibles, props_indoor, props_garden) or an asset id (robot_vacuum);
          none = every module that exists

Machine-readable result lines (consumed by scripts/build-assets.mjs) start with '@@ROBI@@' followed by JSON:
{"t":"ok","id":..,"info":{..},"ms":..} per built asset, {"t":"fail","id":..,"error":..,"trace":..} per failure,
{"t":"warn","msg":..}, and finally {"t":"done",...}. The process exits non-zero if anything failed.
The authoring API is documented in assets/blender/lib/__init__.py."""

import json
import os
import sys
import time
import traceback

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True  # embedded Blender Python may ignore PYTHONDONTWRITEBYTECODE

MARK = "@@ROBI@@"


def emit(**kw) -> None:
    print(MARK + json.dumps(kw, separators=(",", ":")), flush=True)


def parse_args() -> tuple[bool, bool, list[str]]:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    flags = {a for a in argv if a.startswith("--")}
    unknown = flags - {"--preview", "--list"}
    if unknown:
        raise SystemExit(f"unknown option(s): {', '.join(sorted(unknown))}")
    return "--preview" in flags, "--list" in flags, [a for a in argv if not a.startswith("--")]


def main() -> int:
    t_start = time.perf_counter()
    preview, list_only, targets = parse_args()
    from lib import registry  # noqa: E402 - needs HERE on sys.path
    from lib.export import build_one  # noqa: E402

    existing = registry.discover_modules(HERE)
    wanted_modules = [t for t in targets if t in registry.MODULES]
    id_targets = [t for t in targets if t not in registry.MODULES]
    import_all = not targets or bool(id_targets) or list_only
    to_import = existing if import_all else [m for m in wanted_modules if m in existing]
    failed_imports = registry.import_modules(to_import)

    failures = 0
    explicit = set(to_import) if not targets else set(wanted_modules)
    for module, trace in failed_imports.items():
        if module in explicit or list_only:
            failures += 1
            emit(t="fail", id=module, error=f"module {module}.py failed to import", trace=trace)
        else:
            emit(t="warn", msg=f"module {module}.py failed to import (ignored, not requested): {trace.strip().splitlines()[-1]}")
    for module in wanted_modules:
        if module not in existing:
            failures += 1
            emit(t="fail", id=module, error=f"requested module {module}.py does not exist")

    selected: list = []
    seen: set[str] = set()

    def add(defn) -> None:
        if defn.id not in seen:
            seen.add(defn.id)
            selected.append(defn)

    if not targets:
        for d in registry.REGISTRY.values():
            add(d)
    for t in targets:
        if t in registry.MODULES:
            for d in registry.REGISTRY.values():
                if d.module == t:
                    add(d)
        elif t in registry.REGISTRY:
            add(registry.REGISTRY[t])
        else:
            failures += 1
            hint = f" (modules that failed to import: {', '.join(failed_imports)})" if failed_imports else ""
            known = ", ".join(sorted(registry.REGISTRY)) or "none registered"
            emit(t="fail", id=t, error=f"unknown target {t!r}: not a module name or an asset id{hint}. Known assets: {known}")

    built = 0
    for defn in selected:
        if list_only:
            emit(t="asset", id=defn.id, category=defn.category, module=defn.module)
            continue
        try:
            result = build_one(defn, preview=preview)
            built += 1
            emit(t="ok", **result)
        except Exception as exc:  # noqa: BLE001 - one broken asset must not stop the others
            failures += 1
            emit(t="fail", id=defn.id, error=f"{type(exc).__name__}: {exc}", trace=traceback.format_exc())
    emit(t="done", built=built, failed=failures, modules=to_import,
         scope="targeted" if targets else "full", ms=round((time.perf_counter() - t_start) * 1000))
    return 1 if failures else 0


if __name__ == "__main__":
    try:
        code = main()
    except SystemExit:
        raise
    except BaseException as exc:  # noqa: BLE001 - make crashes machine-readable
        emit(t="fatal", error=f"{type(exc).__name__}: {exc}", trace=traceback.format_exc())
        code = 2
    sys.exit(code)
