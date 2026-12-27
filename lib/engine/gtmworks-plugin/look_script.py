"""What a Routine's ``script`` runs before its Agent is woken (#4204, #5424): gtmworks's own fixed code, the same for every
Routine. It asks gtmworks's plugin in the gateway whether anything is new in an App (routine_looks.py), or what the Routines this
one starts after did (routine_after.py), which its file's name says, and hands the answer to Hermes's own gate: a last line of ``{"wakeAgent": false}`` leaves the Agent
asleep, and any other text is put before the Run's task. A look that failed says so in the same way: since v1 Hermes keeps
what a script that exits with a fault wrote for its own log (cron/scheduler_prompt.py), and the Agent was told of a log no
person here can open.

It takes no argument and reads nothing a person or an Agent wrote: the Routine is the one its file is named by
(look_store.py script_name), the profile the folder that file is in, the key that profile's own, and the address the one the
gateway wrote as it started.
"""
import json
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

# Longer than the plugin gives one look (routine_looks.py SECONDS), so its own answer comes first.
WAIT = 260
# What each gate could not do, and what that means.
ASKS = {"look": ("The check for something new could not be made", "This is not the same as nothing new: something may be waiting. Report this to the person."),
        "after": ("What the Routines this one starts after did could not be read",
                  "Do what you can without their results, say in your answer that they are missing, and never present an earlier day's numbers as today's.")}


def main(script: str) -> int:
    """`script` is the Routine's own file, which calls this (routine_looks.py STUB); the exit code to end with, 0 always."""
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")
    path = Path(script).resolve()
    home, named = path.parents[1], re.fullmatch(r"gtmworks-(look|after)-([0-9a-f]{6,64})\.py", path.name)
    asks, end = ASKS["after" if named and named.group(1) == "after" else "look"]
    try:
        body = json.dumps({"profile": home.name, "job": named.group(2),
                           "key": (home / "plugin-data" / "gtmworks" / "look.key").read_text(encoding="ascii")}).encode()
        # The profile's folder is <the Engine's data>/profiles/<name>.
        address = (home.parents[1] / "plugin-data" / "gtmworks" / "look.address").read_text(encoding="ascii").strip()
        request = urllib.request.Request(f"{address}/gtmworks/routine-{named.group(1)}", data=body, headers={"Content-Type": "application/json"})
        # The gateway is on this machine: an install's outbound proxy is not asked for it.
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=WAIT) as answer:
            said = json.load(answer)
        if not isinstance(said, dict) or not isinstance(said.get("say"), str) or not said["say"].strip():
            raise ValueError("no answer")
    except (OSError, ValueError, AttributeError) as error:
        said = {"failed": True, "say": f"{asks} ({type(error).__name__})."}
    if said.get("failed"):
        print(said["say"], end)
        return 0
    print(said["say"])
    return 0

