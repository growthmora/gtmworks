"""Every name gtmworks's plugin takes from Hermes, imported inside the pinned Engine image (#4864).

    docker exec -i -u hermes <engine container> sh -c 'cd /opt/hermes && exec .venv/bin/python -' < scripts/check-engine-names.py

The install job runs it in an Engine that is up (scripts/ci-install-check.sh). It reads every import of the mounted plugin,
those inside functions too, and imports each from Hermes itself, with Hermes's own strict finder in front: a name Hermes
moved and still serves under its old one for a while (hermes_agent/compat/moves.py) fails here with its new one, so a pin
bump never leaves the plugin on a name the next release drops. It ends with status 1 when a name is not there.
"""
import ast
import importlib
import sys
from pathlib import Path

root = Path(sys.argv[1] if len(sys.argv) > 1 else "/opt/hermes/plugins/gtmworks")
sys.path.insert(0, "/opt/hermes")

from hermes_agent.compat.finder import Finder  # noqa: E402
from hermes_agent.compat.moves import MOVES  # noqa: E402

sys.meta_path[:] = [finder for finder in sys.meta_path if not type(finder).__module__.startswith("hermes_agent.compat")]
sys.meta_path.insert(0, Finder(MOVES, strict=True))


def names():
    """(module, name or None, where) for each absolute import; a relative one is the plugin's own."""
    for path in sorted(root.rglob("*.py")):
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            where = f"{path.relative_to(root)}:{getattr(node, 'lineno', 0)}"
            if isinstance(node, ast.Import):
                yield from ((alias.name, None, where) for alias in node.names)
            elif isinstance(node, ast.ImportFrom) and not node.level:
                yield from ((node.module, alias.name, where) for alias in node.names)


def missing(module, name):
    try:
        found = importlib.import_module(module)
        if name is not None and name != "*" and not hasattr(found, name):
            importlib.import_module(f"{module}.{name}")
    except Exception as error:  # a module that breaks while it loads is as missing as one that is not there
        return f"{type(error).__name__}: {error}"
    return None


seen, bad = {}, 0
for module, name, where in names():
    if (module, name) not in seen:
        seen[module, name] = missing(module, name)
    if seen[module, name]:
        bad += 1
        print(f"BAD {where}: {module}{'.' + name if name else ''}: {seen[module, name]}")
if not seen:
    sys.exit(f"no import was read in {root}")
print(f"{len(seen)} names of the plugin asked for in the Engine, {bad} missing")
sys.exit(1 if bad else 0)
