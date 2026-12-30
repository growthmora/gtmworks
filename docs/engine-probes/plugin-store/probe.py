"""Run by run.sh in the pinned Engine's image: many first openings of one new store at once, through the plugin's own files."""
import collections
import importlib.util
import os
import pathlib
import sqlite3
import sys
import tempfile
import threading

ROUNDS = 300
sys.path.insert(0, "/opt/hermes")
import hermes_bootstrap  # noqa: E402,F401 - as every process of the Engine starts

# The dashboard loads this file by its path, and it loads the plugin's other files (hermes_cli/web_server_dashboard.py).
spec = importlib.util.spec_from_file_location("hermes_dashboard_plugin_gtmworks", "/opt/hermes/plugins/gtmworks/dashboard/plugin_api.py")
api = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = api
spec.loader.exec_module(api)
OPENERS = (api.marks._db, api.acts._db, api.servers._db, api.look_store._db)

work = pathlib.Path(tempfile.mkdtemp())
faults, modes = collections.Counter(), collections.Counter()


def opened(opener, together):
    together.wait()
    try:
        opener().close()
    except sqlite3.Error as error:
        faults[f"{type(error).__name__}: {error}"] += 1


for number in range(ROUNDS):
    os.environ["HERMES_HOME"] = str(work / str(number))
    together = threading.Barrier(len(OPENERS))
    threads = [threading.Thread(target=opened, args=(opener, together)) for opener in OPENERS]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    store = sqlite3.connect(work / str(number) / "plugin-data" / "gtmworks" / "data.db")
    modes[store.execute("PRAGMA journal_mode").fetchone()[0]] += 1
    store.close()

print("image", os.environ["PROBE_IMAGE"])
print("1 new stores, each opened by four files at once:", ROUNDS)
print("2 openings that failed:", dict(faults) or 0)
print("3 the mode each store was left in:", dict(modes))
sys.exit(1 if faults or modes != {"wal": ROUNDS} else 0)
